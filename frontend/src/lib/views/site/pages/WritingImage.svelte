<script lang="ts">
  import { ImagePlus, Trash2 } from '@lucide/svelte';
  import { siteText as s } from '../../../i18n/site';
  import { writingText as w } from '../../../i18n/writing';

  let { value, update, disabled = false, processing = $bindable(false) }: {
    value?: string;
    update: (image: string) => void;
    disabled?: boolean;
    processing?: boolean;
  } = $props();
  let picker: HTMLInputElement;
  let failed = $state(false);
  async function choose(file?: File) {
    if (!file || processing || disabled) return;
    failed = false;
    processing = true;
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
          update(image);
          return;
        }
      }
      failed = true;
    } catch {
      failed = true;
    } finally {
      bitmap?.close();
      processing = false;
    }
  }
</script>

<div class="upload">
  <button class="site-btn sm" disabled={disabled || processing} onclick={() => picker.click()}
    ondragover={(event) => event.preventDefault()} ondrop={(event) => {
      event.preventDefault();
      void choose(event.dataTransfer?.files[0]);
    }}>
    <ImagePlus size={14} />{processing ? $s.loading : $s.uploadRefImage}
  </button>
  <input type="file" hidden bind:this={picker} accept="image/jpeg,image/png" onchange={(event) => {
    void choose(event.currentTarget.files?.[0]);
    event.currentTarget.value = '';
  }} />
  {#if value}
    <button class="site-btn sm" disabled={disabled || processing} onclick={() => { update(''); failed = false; }}>
      <Trash2 size={13} />{$s.clearRefImage}
    </button>
  {/if}
  <p class="site-note">{$w.chartHint}</p>
  {#if failed}<p class="site-alert error" role="alert">{$w.imageError}</p>{/if}
  {#if value?.startsWith('data:image/jpeg;base64,')}
    <img src={value} alt={$s.uploadRefImage} />
  {/if}
</div>

<style>
  .upload { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
  p { width:100%; }
  img { max-width:100%; max-height:340px; object-fit:contain; border-radius:8px; }
</style>
