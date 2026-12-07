import { useEffect, useRef, useState } from 'preact/hooks';
import jsQR from 'jsqr';
import { Icon } from './common.jsx';

/** Full-screen camera that reads the pairing QR code. */
export function Scanner({ onCode, onClose }) {
  const video = useRef();
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream, timer, alive = true;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { willReadFrequently: true });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (!alive) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        const tick = () => {
          if (!alive) return;
          const v = video.current;
          if (v && v.videoWidth) {
            const s = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
            c.width = v.videoWidth * s; c.height = v.videoHeight * s;
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const img = ctx.getImageData(0, 0, c.width, c.height);
            const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (r?.data && onCode(r.data)) return;
          }
          timer = setTimeout(tick, 200);
        };
        tick();
      } catch (e) {
        setErr('Could not open the camera. Allow camera access for this app, or type the code instead.');
      }
    })();
    return () => { alive = false; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div class="scanner" role="dialog" aria-label="Scan code">
      <video ref={video} playsInline muted />
      <div class="scan-frame" />
      <div class="scan-help">{err || 'Point the camera at the code on your computer screen.'}</div>
      <button class="btn block big" onClick={onClose}><Icon name="x" /> Close</button>
    </div>
  );
}
