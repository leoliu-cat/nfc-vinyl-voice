import { neon } from '@neondatabase/serverless';

const routes = {
  audio: ['GET', 'PUT', 'DELETE'],
  metadata: ['GET', 'PUT'],
};
const responseHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const cors = { Vary: 'Origin' };
    if (request.headers.get('Origin') === 'https://audio.sharememori.com') {
      cors['Access-Control-Allow-Origin'] = 'https://audio.sharememori.com';
    }
    const respond = (body, status, headers) =>
      new Response(body, { status, headers: { ...responseHeaders, ...cors, ...headers } });
    const route = /^\/api\/(audio|metadata)\/(card-[0-9]{4,12})$/.exec(pathname);
    if (!route) return respond('Not found', 404);
    const [, resource, id] = route;
    const method = request.method;
    if (method === 'OPTIONS') {
      if (!cors['Access-Control-Allow-Origin']) return respond('Origin not allowed', 403);
      return respond(null, 204, {
        'Access-Control-Allow-Methods': routes[resource].join(', '),
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      });
    }
    if (!routes[resource].includes(method)) {
      return respond('Method not allowed', 405, { Allow: routes[resource].join(', ') });
    }

    const credential = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '');
    if (!credential) return respond('Invalid card credentials', 401);

    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(credential[1]));
      const signatureHash = Array.from(new Uint8Array(digest), byte =>
        byte.toString(16).padStart(2, '0')).join('');
      const sql = neon(env.NEON_DATABASE_URL);
      const cards = await sql`
        SELECT 1 FROM nfc_cards WHERE card_id = ${id} AND signature_hash = ${signatureHash}
      `;
      if (cards.length === 0) return respond('Invalid card credentials', 401);

      if (resource === 'metadata') {
        if (method === 'GET') {
          const rows = await sql`SELECT spotify_track_id FROM recordings WHERE id = ${id}`;
          return Response.json({ spotifyTrackId: rows[0]?.spotify_track_id ?? null }, {
            headers: { ...responseHeaders, ...cors },
          });
        }

        const metadata = await request.json().catch(() => null);
        const trackId = metadata?.spotifyTrackId;
        if (typeof trackId !== 'string' || !/^[a-zA-Z0-9]{22}$/.test(trackId)) {
          return respond('Invalid Spotify track ID', 400);
        }
        await sql`
          INSERT INTO recordings (id, spotify_track_id) VALUES (${id}, ${trackId})
          ON CONFLICT (id) DO UPDATE SET spotify_track_id = EXCLUDED.spotify_track_id
        `;
        return respond(null, 204);
      }

      // Keep the existing key so previously uploaded recordings are still available.
      const key = `${id}.mp4`;
      if (method === 'GET') {
        const object = await env.AUDIO_BUCKET.get(key);
        if (!object) return respond('Not found', 404);
        return respond(object.body, 200, {
          'Content-Type': object.httpMetadata?.contentType ?? 'audio/mp4',
        });
      }
      if (method === 'DELETE') {
        await env.AUDIO_BUCKET.delete(key);
        return respond(null, 204);
      }

      const contentType = request.headers.get('Content-Type')?.split(';')[0].trim();
      if (!request.body || !['audio/mp4', 'audio/webm'].includes(contentType)) {
        return respond('Unsupported audio format', 415);
      }
      await env.AUDIO_BUCKET.put(key, request.body, { httpMetadata: { contentType } });
      return respond(null, 204);
    } catch {
      return respond('Unable to complete request', 500);
    }
  },
};
