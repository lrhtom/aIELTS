import { writingFlow as f } from '../../../i18n/writingFlow';
import * as View from '../../../react/view';
import './WritingImage.css';
import { ImagePlus, Trash2 } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
import { writingText as w } from '../../../i18n/writing';
type ViewProps = {
  value?: string;
  update: (image: string) => void;
  disabled?: boolean;
  processing?: boolean;
};
const WritingImage = View.component<ViewProps>(function WritingImage(__input) {
  const value = View.prop(__input, 'value');
  const update = View.prop(__input, 'update');
  const disabled = View.prop(__input, 'disabled', () => false);
  const processing = View.prop(__input, 'processing', () => false);
  let picker: HTMLInputElement;
  const failed = View.state(false);

  async function choose(file?: File) {
    if (!file || processing.value || disabled.value) return;
    failed.value = false;
    processing.value = true;
    let bitmap: ImageBitmap | undefined;
    try {
      if (file.size > 10 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)) throw new Error();
      bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error();
      const max = Math.max(bitmap.width, bitmap.height);
      for (const dimension of [1500, 1200, 900, 700, 540]) {
        const ratio = Math.min(1, dimension / max);
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const image = canvas.toDataURL('image/jpeg', 0.82);
        if (image.startsWith('data:image/jpeg;base64,') && image.length < 109220) {
          update.value(image);
          return;
        }
      }
      failed.value = true;
    } catch {
      failed.value = true;
    } finally {
      bitmap?.close();
      processing.value = false;
    }
  }
  return () => (
    <div className={View.classes('upload', 'view-writingimage')}>
      <button
        disabled={disabled.value || processing.value}
        onClick={() => picker.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void choose(event.dataTransfer?.files[0]);
        }}
        className={View.classes('site-btn sm', 'view-writingimage')}
      >
        <ImagePlus size={14} />
        {processing.value ? s.value.loading : f.value.image}
      </button>
      <input
        type="file"
        hidden={true}
        accept="image/jpeg,image/png"
        onChange={(event) => {
          void choose(event.currentTarget.files?.[0]);
          event.currentTarget.value = '';
        }}
        className="view-writingimage"
        ref={View.refFor(__input, 'picker', (__node) => {
          picker = __node;
        })}
      />
      {value.value ? (
        <button
          disabled={disabled.value || processing.value}
          onClick={() => {
            update.value('');
            failed.value = false;
          }}
          className={View.classes('site-btn sm', 'view-writingimage')}
        >
          <Trash2 size={13} />
          {s.value.clearRefImage}
        </button>
      ) : null}
      <p className={View.classes('site-note', 'view-writingimage')}>{w.value.chartHint}</p>
      {failed.value ? (
        <p role="alert" className={View.classes('site-alert error', 'view-writingimage')}>
          {w.value.imageError}
        </p>
      ) : null}
      {value.value?.startsWith('data:image/jpeg;base64,') ? (
        <img src={value.value} alt={f.value.image} className="view-writingimage" />
      ) : null}
    </div>
  );
});
export default WritingImage;
