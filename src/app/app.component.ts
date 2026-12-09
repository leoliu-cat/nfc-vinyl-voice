import { Component, OnInit, OnDestroy, ChangeDetectorRef, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
const API_BASE_URL = 'https://api.sharememori.com';
const RECORDING_LIMIT_SECONDS = 120;

class CardApiError extends Error {
  constructor(readonly status: number) {
    super(`Card API returned HTTP ${status}`);
  }
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html'
})
export class AppComponent implements OnInit, OnDestroy {
  appState: 'IDLE' | 'RECORDING' | 'PLAYING_AUDIO' | 'PLAYING_SPOTIFY' = 'IDLE';
  hasRecording = false;
  remainingRecordingSeconds = RECORDING_LIMIT_SECONDS;
  audioUrl: string | null = null;
  recordingFilename = '';
  isConfirmingDelete = false;
  isSyncing = false;
  syncMessage = 'Syncing...';
  spotifyTrackId = '0tgVpDi06FyKpA1z0VMD4v';
  isEditingSpotify = false;
  spotifyInput = '';
  private cardId = '';
  private cardSignature = '';
  cardUnavailable = false;
  isSpotifyPlaying = false;
  spotifyController: any = null;
  
  isInvalidNfc = false;

  toastMessage = '';
  isToastVisible = false;
  toastTimeout: any;

  mediaRecorder: MediaRecorder | null = null;
  audioChunks: Blob[] = [];
  audioElement = new Audio();
  private recordingInterval?: ReturnType<typeof setInterval>;
  private recordingTimeout?: ReturnType<typeof setTimeout>;

  constructor(private sanitizer: DomSanitizer, private cdr: ChangeDetectorRef, private ngZone: NgZone) {
    this.audioElement.onended = () => {
      this.ngZone.run(() => {
        this.appState = 'IDLE';
        this.cdr.detectChanges();
      });
    };
  }

  safeSpotifyUrl!: SafeResourceUrl;

  updateSpotifyUrl() {
    this.safeSpotifyUrl = this.sanitizer.bypassSecurityTrustResourceUrl(`https://open.spotify.com/embed/track/${this.spotifyTrackId}?utm_source=generator`);
    if (this.spotifyController) {
      this.spotifyController.loadUri(`spotify:track:${this.spotifyTrackId}`);
    }
  }

  loadSpotifyApi() {
    if ((window as any).SpotifyIframeApiReady) {
      this.initSpotifyController();
      return;
    }

    (window as any).onSpotifyIframeApiReady = (IFrameAPI: any) => {
      (window as any).SpotifyIframeApiReady = true;
      (window as any).SpotifyIFrameAPI = IFrameAPI;
      this.initSpotifyController();
    };

    const script = document.createElement('script');
    script.src = 'https://open.spotify.com/embed/iframe-api/v1';
    script.async = true;
    document.body.appendChild(script);
  }

  initSpotifyController() {
    const IFrameAPI = (window as any).SpotifyIFrameAPI;
    if (!IFrameAPI) return;

    const element = document.getElementById('spotify-iframe');
    if (!element) return;

    const options = {
      width: '100%',
      height: '152',
      uri: `spotify:track:${this.spotifyTrackId}`
    };

    const callback = (EmbedController: any) => {
      this.spotifyController = EmbedController;

      EmbedController.addListener('playback_update', (e: any) => {
        this.ngZone.run(() => {
          this.isSpotifyPlaying = !e.data.isPaused;
          if (this.isSpotifyPlaying && this.appState === 'PLAYING_AUDIO') {
            this.audioElement.pause();
            this.appState = 'IDLE';
          }
          this.cdr.detectChanges();
        });
      });
    };

    IFrameAPI.createController(element, options, callback);
  }



  triggerToast(message: string) {
    this.toastMessage = message;
    this.isToastVisible = true;
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      this.isToastVisible = false;
      this.cdr.detectChanges();
    }, 3000);
  }

  private async cardRequest(resource: 'audio' | 'metadata', init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.cardSignature}`);
    const response = await fetch(`${API_BASE_URL}/api/${resource}/${this.cardId}`, {
      ...init, headers, cache: 'no-store', redirect: 'error',
    });
    if (!response.ok && !(resource === 'audio' && !init.method && response.status === 404)) {
      throw new CardApiError(response.status);
    }
    return response;
  }

  private setRecording(blob: Blob | null) {
    this.audioElement.pause();
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audioUrl = blob ? URL.createObjectURL(blob) : null;
    const extension = blob?.type.split(';')[0] === 'audio/webm' ? 'webm' : 'mp4';
    this.recordingFilename = blob ? `memori-${this.cardId}.${extension}` : '';
    this.hasRecording = Boolean(blob);
    this.appState = 'IDLE';
    if (this.audioUrl) {
      this.audioElement.src = this.audioUrl;
    } else {
      this.audioElement.removeAttribute('src');
    }
    this.audioElement.load();
  }

  async ngOnInit() {
    const params = new URLSearchParams(window.location.search);
    this.cardId = params.get('id') ?? '';
    this.cardSignature = params.get('sig') ?? '';
    if (!/^card-[0-9]{4,12}$/.test(this.cardId) || !/^[a-f0-9]{64}$/.test(this.cardSignature)) {
      this.isInvalidNfc = true;
      return;
    }

    this.isSyncing = true;
    try {
      const metadata = await this.cardRequest('metadata');
      const { spotifyTrackId } = await metadata.json();
      if (spotifyTrackId) this.spotifyTrackId = spotifyTrackId;
      this.updateSpotifyUrl();

      const audio = await this.cardRequest('audio');
      if (audio.ok) {
        let blob = await audio.blob();
        // Earlier Workers labelled WebM recordings as MP4.
        if (blob.type === 'audio/mp4' && blob.size >= 4) {
          const header = new DataView(await blob.slice(0, 4).arrayBuffer());
          if (header.getUint32(0) === 0x1a45dfa3) blob = blob.slice(0, blob.size, 'audio/webm');
        }
        this.setRecording(blob);
      }
    } catch (error) {
      this.isInvalidNfc = error instanceof CardApiError && error.status === 401;
      this.cardUnavailable = !this.isInvalidNfc;
    } finally {
      this.isSyncing = false;
      this.cdr.detectChanges();
    }

    if (!this.isInvalidNfc && !this.cardUnavailable) this.loadSpotifyApi();
  }

  ngOnDestroy() {
    this.clearRecordingTimers();
    this.audioElement.pause();
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
  }

  async startRecording() {
    let stream: MediaStream | undefined;
    try {
      this.syncMessage = 'Waking up microphone...';
      this.isSyncing = true;
      this.cdr.detectChanges();

      // Wake up the audio hardware via playback path early
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          ctx.resume();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0; // Silent
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(0);
          osc.stop(ctx.currentTime + 0.1);
        }
      } catch (e) {}

      stream = await navigator.mediaDevices.getUserMedia({ audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      } });
      
      // Much shorter warmup to prevent long UX delay, hardware is kept awake by AudioCtx
      await new Promise(resolve => setTimeout(resolve, 300));

      this.isSyncing = false;
      this.syncMessage = 'Syncing...'; // reset

      let options: MediaRecorderOptions = {};
      if (MediaRecorder.isTypeSupported('audio/mp4')) {
        options.mimeType = 'audio/mp4';
      } else if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        options.mimeType = 'audio/webm;codecs=opus';
      } else if (MediaRecorder.isTypeSupported('audio/webm')) {
        options.mimeType = 'audio/webm';
      }

      this.mediaRecorder = new MediaRecorder(stream, options.mimeType ? options : undefined);
      this.audioChunks = [];

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.audioChunks.push(e.data);
      };

      this.mediaRecorder.onstop = () => {
        this.clearRecordingTimers();
        this.mediaRecorder?.stream.getTracks().forEach(track => track.stop());
        this.ngZone.run(async () => {
          const actualMimeType = this.mediaRecorder!.mimeType || (this.audioChunks[0] && this.audioChunks[0].type) || 'audio/webm';
          const audioBlob = new Blob(this.audioChunks, { type: actualMimeType });
          this.isSyncing = true;
          this.cdr.detectChanges();
          
          try {
            await this.cardRequest('audio', { method: 'PUT', body: audioBlob });
            this.setRecording(audioBlob);
            this.triggerToast("Recording saved!");
          } catch (error) {
            console.error("Upload failed", error);
            this.triggerToast("Failed to save recording");
          } finally {
            this.isSyncing = false;
            this.appState = 'IDLE';
            this.cdr.detectChanges();
          }
        });
      };

      this.mediaRecorder.start();
      this.appState = 'RECORDING';
      this.startRecordingCountdown();
    } catch (err) {
      stream?.getTracks().forEach(track => track.stop());
      this.isSyncing = false;
      console.error("Microphone access denied", err);
      this.triggerToast("Microphone access denied");
    }
  }

  private startRecordingCountdown() {
    this.clearRecordingTimers();
    this.remainingRecordingSeconds = RECORDING_LIMIT_SECONDS;
    const limitMilliseconds = RECORDING_LIMIT_SECONDS * 1000;
    const deadline = performance.now() + limitMilliseconds;
    this.recordingInterval = setInterval(() => {
      this.remainingRecordingSeconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      if (this.remainingRecordingSeconds === 0) this.stopRecording();
      this.cdr.detectChanges();
    }, 1000);
    this.recordingTimeout = setTimeout(() => this.stopRecording(), limitMilliseconds);
  }

  private clearRecordingTimers() {
    clearInterval(this.recordingInterval);
    clearTimeout(this.recordingTimeout);
  }

  stopRecording() {
    this.clearRecordingTimers();
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
      this.mediaRecorder.stream.getTracks().forEach(track => track.stop());
    }
  }

  toggleAudioPlayback() {
    if (this.appState === 'PLAYING_AUDIO') {
      this.audioElement.pause();
      this.appState = 'IDLE';
    } else {
      if (!this.audioElement.src) {
        this.triggerToast("No audio source found");
        return;
      }
      const playPromise = this.audioElement.play();
      if (playPromise !== undefined) {
        playPromise.catch(e => {
          console.error("Audio play failed:", e);
          this.appState = 'IDLE';
          
          if (e.name === 'NotSupportedError') {
             this.triggerToast("Audio format not supported on this device. (Please try re-recording)");
          } else {
             this.triggerToast("Unable to play recording.");
          }
          this.cdr.detectChanges();
        });
      }
      this.appState = 'PLAYING_AUDIO';
      if (this.spotifyController && this.isSpotifyPlaying) {
        this.spotifyController.pause();
      }
    }
  }

  async deleteRecording() {
    this.isConfirmingDelete = false;
    this.isSyncing = true;
    this.cdr.detectChanges();
    
    try {
      await this.cardRequest('audio', { method: 'DELETE' });
      this.setRecording(null);
      this.triggerToast("Recording deleted");
    } catch {
      this.triggerToast("Failed to delete recording");
    } finally {
      this.isSyncing = false;
      this.cdr.detectChanges();
    }
  }

  onPaste(event: ClipboardEvent) {
    const pastedText = event.clipboardData?.getData('text');
    if (pastedText) {
      this.spotifyInput = pastedText;
      event.preventDefault();
    }
  }

  async saveSpotifyTrack() {
    let newId = "";
    if (this.spotifyInput.includes("track/")) {
      const parts = this.spotifyInput.split("track/");
      newId = parts[1].split("?")[0].split("/")[0];
    } else {
      newId = this.spotifyInput.trim();
    }
    
    if (!/^[a-zA-Z0-9]{22}$/.test(newId)) {
      this.triggerToast("Invalid Spotify link");
      return;
    }

    this.isSyncing = true;
    try {
      await this.cardRequest('metadata', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotifyTrackId: newId }),
      });
      this.spotifyTrackId = newId;
      this.updateSpotifyUrl();
      this.isEditingSpotify = false;
      this.spotifyInput = "";
      this.triggerToast("Spotify track updated!");
    } catch {
      this.triggerToast("Failed to save Spotify track");
    } finally {
      this.isSyncing = false;
      this.cdr.detectChanges();
    }
  }
}
