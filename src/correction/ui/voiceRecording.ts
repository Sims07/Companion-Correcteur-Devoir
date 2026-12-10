export const voiceRecordingLimit = 25;

interface VoiceRecording {
  finish(): Promise<Blob>;
}

function release(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

export async function beginVoiceRecording(
  signal: AbortSignal,
  onMaximum: () => void,
  onFailure: () => void,
): Promise<VoiceRecording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') {
    throw new Error('Le micro n’est pas disponible dans ce navigateur. Saisissez le texte à la place.');
  }
  signal.throwIfAborted();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  if (signal.aborted) {
    release(stream);
    signal.throwIfAborted();
  }

  let recorder: MediaRecorder;
  try {
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
      .find((type) => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch (error) {
    release(stream);
    throw error;
  }

  const chunks: Blob[] = [];
  let finishRequest: { resolve: (blob: Blob) => void; reject: (error: Error) => void } | undefined;
  let timer: ReturnType<typeof setTimeout>;
  function cleanUp() {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    release(stream);
    chunks.length = 0;
  }
  function abort() {
    if (recorder.state !== 'inactive') recorder.stop();
    finishRequest?.reject(new DOMException('Enregistrement annulé.', 'AbortError'));
    cleanUp();
  }
  recorder.ondataavailable = ({ data }) => {
    if (data.size && !signal.aborted) chunks.push(data);
  };
  recorder.onerror = () => {
    finishRequest?.reject(new Error('Le micro a interrompu l’enregistrement.'));
    cleanUp();
    onFailure();
  };
  recorder.onstop = () => {
    if (signal.aborted) return;
    if (finishRequest) {
      const firstChunk = chunks[0];
      if (firstChunk) finishRequest.resolve(new Blob(chunks, { type: recorder.mimeType || firstChunk.type }));
      else finishRequest.reject(new Error('Aucun audio n’a été enregistré. Réessayez ou saisissez le texte.'));
    } else {
      onFailure();
    }
    cleanUp();
  };

  signal.addEventListener('abort', abort, { once: true });
  timer = setTimeout(onMaximum, voiceRecordingLimit * 1000);
  try {
    recorder.start();
  } catch (error) {
    cleanUp();
    throw error;
  }
  return {
    finish() {
      if (signal.aborted || recorder.state === 'inactive' || finishRequest) {
        return Promise.reject(new Error('L’enregistrement n’est plus disponible.'));
      }
      clearTimeout(timer);
      return new Promise<Blob>((resolve, reject) => {
        finishRequest = { resolve, reject };
        recorder.stop();
      });
    },
  };
}
