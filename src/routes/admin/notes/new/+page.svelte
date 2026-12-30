<script lang="ts">
  import { onDestroy } from 'svelte';
  import NoteReviewPanel from '$lib/components/admin/NoteReviewPanel.svelte';
  import QualityWarningsPanel from '$lib/components/admin/QualityWarningsPanel.svelte';
  import MarkdownEditor from '$lib/components/MarkdownEditor.svelte';
  import { Select } from '$lib/components/ui';
  import type { UiSelectOption } from '$lib/components/ui';
  import { createInlineMediaSnippet } from '$lib/utils/inline-media';
  import { CATEGORIES } from '$lib/utils/note-taxonomy';
  import type { ActionData, PageData } from './$types';

  type NoteStatus = 'draft' | 'published';
  type NoteMediaType = 'image-jpeg' | 'image-png' | 'image-svg' | 'image-gif' | 'video-mp4';
  type FormValues = NonNullable<ActionData>['values'];
  type UploadStatus = 'idle' | 'uploading' | 'success' | 'error';
  type UploadResponse = {
    key: string;
    uploadUrl: string;
    uploadMethod: 'PUT';
    uploadHeaders: {
      'Content-Type': string;
    };
    imageUrl: string;
  };
  type PendingInlineUpload = {
    blobUrl: string;
    file: File;
    kind: 'image' | 'video';
    caption: string;
  };
  type PendingCoverUpload = {
    blobUrl: string;
    file: File;
  };

  const MEDIA_TYPE_OPTIONS: Array<{ value: NoteMediaType; label: string }> = [
    { value: 'image-jpeg', label: 'JPEG image' },
    { value: 'image-png', label: 'PNG image' },
    { value: 'image-svg', label: 'SVG image' },
    { value: 'image-gif', label: 'GIF image' },
    { value: 'video-mp4', label: 'MP4 video' },
  ];

  const categoryOptions: UiSelectOption[] = [
    { value: '', label: 'Uncategorized' },
    ...CATEGORIES.map((c) => ({ value: c, label: c })),
  ];

  const statusOptions: UiSelectOption[] = [
    { value: 'draft', label: 'Draft' },
    { value: 'published', label: 'Published' },
  ];

  const mediaTypeOptions: UiSelectOption[] = MEDIA_TYPE_OPTIONS;

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let resolvedSlugs = $derived(new Set(data.noteSlugs));

  function valuesFromForm(): FormValues | undefined {
    return form?.values;
  }

  const initialValues = valuesFromForm();

  let title = $state(initialValues?.title ?? '');
  let takeaway = $state(initialValues?.takeaway ?? '');
  let body = $state(initialValues?.body ?? '');
  let category = $state(initialValues?.category ?? '');
  let status = $state<NoteStatus>(initialValues?.status ?? 'draft');
  let publishedAt = $state(initialValues?.publishedAt ?? '');
  let series = $state(initialValues?.series ?? '');
  let image = $state(initialValues?.image ?? '');
  let mediaType = $state<NoteMediaType>(initialValues?.mediaType ?? 'image-jpeg');
  let tags = $state<string[]>(initialValues?.tags ?? []);
  let tagDraft = $state('');
  let uploadStatus = $state<UploadStatus>('idle');
  let uploadMessage = $state('');
  let inlineUploadStatus = $state<UploadStatus>('idle');
  let inlineUploadMessage = $state('');
  let pendingInlineUploads = $state<PendingInlineUpload[]>([]);
  let pendingCoverUpload = $state<PendingCoverUpload | null>(null);
  let createInFlight = $state(false);

  let formValues = $derived(valuesFromForm());
  let tagsValue = $derived(
    [...tags, normalizeTag(tagDraft)].filter((tag, index, all) => tag && all.indexOf(tag) === index).join(','),
  );
  let slugPreview = $derived(slugPreviewFromTitle(title));
  let wordCount = $derived(body.trim() === '' ? 0 : body.trim().split(/\s+/).length);

  $effect(() => {
    if (!formValues) return;

    createInFlight = false;
    title = formValues.title;
    takeaway = formValues.takeaway;
    body = formValues.body;
    category = formValues.category;
    status = formValues.status;
    publishedAt = formValues.publishedAt;
    series = formValues.series;
    image = formValues.image;
    mediaType = formValues.mediaType;
    tags = formValues.tags;
  });

  function normalizeTag(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9_-]/g, '');
  }

  function slugPreviewFromTitle(value: string): string {
    return value
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function addTag(): void {
    const nextTag = normalizeTag(tagDraft);
    if (nextTag && !tags.includes(nextTag)) {
      tags = [...tags, nextTag];
    }
    tagDraft = '';
  }

  function removeTag(tag: string): void {
    tags = tags.filter((currentTag) => currentTag !== tag);
  }

  function handleTagKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ',') return;

    event.preventDefault();
    addTag();
  }

  function inferMediaTypeFromMime(mimeType: string): NoteMediaType {
    if (mimeType === 'image/png') return 'image-png';
    if (mimeType === 'image/svg+xml') return 'image-svg';
    if (mimeType === 'image/gif') return 'image-gif';
    if (mimeType === 'video/mp4') return 'video-mp4';
    return 'image-jpeg';
  }

  function inferInlineKindFromMime(mimeType: string): 'image' | 'video' {
    return mimeType === 'video/mp4' ? 'video' : 'image';
  }

  function filenameStem(name: string): string {
    return name
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
  }

  function releaseObjectUrl(url: string): void {
    URL.revokeObjectURL(url);
  }

  function removePendingInlineUploadByBlobUrl(blobUrl: string): void {
    pendingInlineUploads = pendingInlineUploads.filter((pending) => pending.blobUrl !== blobUrl);
  }

  function clearPendingCoverUpload(): void {
    if (pendingCoverUpload) {
      releaseObjectUrl(pendingCoverUpload.blobUrl);
      pendingCoverUpload = null;
    }
  }

  function isUploadResponse(value: unknown): value is UploadResponse {
    if (typeof value !== 'object' || value === null) return false;

    const candidate = value as Record<string, unknown>;
    return (
      typeof candidate.key === 'string' &&
      typeof candidate.uploadUrl === 'string' &&
      typeof candidate.imageUrl === 'string' &&
      typeof candidate.uploadHeaders === 'object' &&
      candidate.uploadHeaders !== null
    );
  }

  async function handleCoverUpload(event: Event): Promise<void> {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;

    const file = input.files?.[0];
    if (!file) return;

    uploadStatus = 'uploading';
    uploadMessage = 'Adding the cover...';

    try {
      clearPendingCoverUpload();
      const blobUrl = URL.createObjectURL(file);
      pendingCoverUpload = { blobUrl, file };
      image = blobUrl;
      mediaType = inferMediaTypeFromMime(file.type);
      uploadStatus = 'success';
      uploadMessage = `Added ${file.name}. It uploads when you create the note.`;
      input.value = '';
    } catch {
      uploadStatus = 'error';
      uploadMessage = 'The file couldn’t be added. Try again.';
    }
  }

  async function uploadMedia(file: File): Promise<UploadResponse> {
    const response = await fetch('/api/admin/media/upload-url', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filename: file.name,
        contentType: file.type,
      }),
    });

    const payload: unknown = await response.json();
    if (!response.ok || !isUploadResponse(payload)) {
      throw new Error('Unable to prepare upload.');
    }

    const uploadResult = await fetch(payload.uploadUrl, {
      method: payload.uploadMethod,
      headers: payload.uploadHeaders,
      body: file,
    });

    if (!uploadResult.ok) {
      throw new Error('Upload failed.');
    }

    return payload;
  }

  async function handleInlineMediaUpload(event: Event): Promise<void> {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;

    const file = input.files?.[0];
    if (!file) return;

    inlineUploadStatus = 'uploading';
    inlineUploadMessage = 'Adding the file...';

    try {
      const blobUrl = URL.createObjectURL(file);
      const kind = inferInlineKindFromMime(file.type);
      const caption = filenameStem(file.name);
      const snippet = createInlineMediaSnippet({
        src: blobUrl,
        kind,
        caption,
        alt: caption,
        align: kind === 'video' ? 'wide' : 'center',
      });

      pendingInlineUploads = [...pendingInlineUploads, { blobUrl, file, kind, caption }];
      body = body.trim() === '' ? `${snippet}\n` : `${body.trimEnd()}\n\n${snippet}\n`;
      inlineUploadStatus = 'success';
      inlineUploadMessage = `Added ${file.name}. It uploads when you create the note.`;
      input.value = '';
    } catch {
      inlineUploadStatus = 'error';
      inlineUploadMessage = 'The file couldn’t be added. Try again.';
    }
  }

  function handleImageInputChange(): void {
    if (pendingCoverUpload && image !== pendingCoverUpload.blobUrl) {
      clearPendingCoverUpload();
    }
  }

  async function flushPendingInlineUploads(): Promise<void> {
    const activePending = pendingInlineUploads.filter((pending) => body.includes(pending.blobUrl));
    const removedPending = pendingInlineUploads.filter((pending) => !body.includes(pending.blobUrl));

    for (const removed of removedPending) {
      releaseObjectUrl(removed.blobUrl);
    }

    if (activePending.length === 0) {
      pendingInlineUploads = [];
      return;
    }

    let nextBody = body;
    inlineUploadStatus = 'uploading';

    for (let index = 0; index < activePending.length; index += 1) {
      const pending = activePending[index];
      inlineUploadMessage = `Uploading file ${index + 1} of ${activePending.length}...`;

      try {
        const payload = await uploadMedia(pending.file);
        nextBody = nextBody.split(pending.blobUrl).join(payload.imageUrl);
        releaseObjectUrl(pending.blobUrl);
        removePendingInlineUploadByBlobUrl(pending.blobUrl);
      } catch {
        body = nextBody;
        inlineUploadStatus = 'error';
        inlineUploadMessage = 'A file didn’t upload, so the note isn’t created yet. Try again.';
        throw new Error('Failed to upload inline media.');
      }
    }

    body = nextBody;
    pendingInlineUploads = [];
    inlineUploadStatus = 'success';
    inlineUploadMessage = 'Files uploaded.';
  }

  async function flushPendingCoverUpload(): Promise<void> {
    if (!pendingCoverUpload || image !== pendingCoverUpload.blobUrl) {
      return;
    }

    uploadStatus = 'uploading';
    uploadMessage = 'Uploading the cover...';

    try {
      const payload = await uploadMedia(pendingCoverUpload.file);
      image = payload.imageUrl;
      releaseObjectUrl(pendingCoverUpload.blobUrl);
      pendingCoverUpload = null;
      uploadStatus = 'success';
      uploadMessage = 'Cover uploaded.';
    } catch {
      uploadStatus = 'error';
      uploadMessage = 'The cover didn’t upload, so the note isn’t created yet. Try again.';
      throw new Error('Failed to upload cover media.');
    }
  }

  async function handleCreateSubmit(event: SubmitEvent): Promise<void> {
    if (createInFlight) return;

    const formElement = event.currentTarget;
    if (!(formElement instanceof HTMLFormElement)) return;

    if (!formElement.reportValidity()) {
      return;
    }

    event.preventDefault();
    createInFlight = true;

    try {
      await flushPendingInlineUploads();
      await flushPendingCoverUpload();
      formElement.submit();
    } catch {
      createInFlight = false;
    }
  }

  onDestroy(() => {
    for (const pending of pendingInlineUploads) {
      releaseObjectUrl(pending.blobUrl);
    }
    clearPendingCoverUpload();
  });
</script>

<svelte:head>
  <title>New note | Glass Atlas Admin</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main id="main" tabindex="-1" class="editor-shell" aria-labelledby="page-title">
  <header class="editor-header">
    <div>
      <h1 id="page-title">Create note</h1>
      <p class="lede">Once it is created you can keep editing it and see a preview.</p>
    </div>
    <a class="back-link" href="/admin">All notes</a>
  </header>

  {#if form?.message}
    <p class="form-message" role="alert">{form.message}</p>
  {/if}

  <form method="POST" action="?/create" class="editor-grid" onsubmit={handleCreateSubmit}>
    <input type="hidden" name="body" value={body} />
    <input type="hidden" name="tags" value={tagsValue} />

    <section class="editor-main" aria-label="Note content fields">
      <div class="status-panel" aria-label="Generated note metadata">
        <div>
          <span class="panel-label">Address</span>
          <strong>{slugPreview || 'Comes from the title'}</strong>
          <span>Made from the title when you create the note. It doesn’t change after that.</span>
        </div>
        <div>
          <span class="panel-label">Body</span>
          <strong>{wordCount} words</strong>
          <span>The chat can use the note once it is published.</span>
        </div>
      </div>

      <QualityWarningsPanel {title} {takeaway} {body} />

      <div class="form-panel">
        <label class="field-row">
          <span class="field-label">
            <strong>Title *</strong>
            <small>As readers see it.</small>
          </span>
          <input class="ga-input" bind:value={title} name="title" required placeholder="A clear, specific title" />
        </label>

        <label class="field-row">
          <span class="field-label">
            <strong>Takeaway</strong>
            <small>One sentence. Readers see it under the title, and the chat uses it.</small>
          </span>
          <textarea class="ga-input" bind:value={takeaway} name="takeaway" rows="3" placeholder="What should a reader remember?" ></textarea>
        </label>

        <div class="field-row">
          <span class="field-label">
            <strong>Category</strong>
            <small>One topic. It gives the note its colour.</small>
          </span>
          <Select
            items={categoryOptions}
            bind:value={category}
            name="category"
            placeholder="Uncategorized"
            class="field-select"
          />
        </div>

        <div class="field-row">
          <span class="field-label">
            <strong>Tags</strong>
            <small>Readers can search for them.</small>
          </span>
          <div class="tag-input">
            <div class="tag-list" aria-label="Selected tags">
              {#each tags as tag (tag)}
                <button type="button" class="tag-chip" onclick={() => removeTag(tag)}>#{tag} ×</button>
              {/each}
              <input
                class="ga-input"
                bind:value={tagDraft}
                onkeydown={handleTagKeydown}
                onblur={addTag}
                placeholder="Add a tag and press Enter"
                aria-label="Add tag"
              />
            </div>
          </div>
        </div>
      </div>

      <section class="body-section" aria-labelledby="body-title">
        <div class="section-heading">
          <p class="eyebrow" id="body-title">Body / Markdown</p>
          <p>Link to another note with {'[[note-address|your words]]'}</p>
        </div>
        <div class="inline-media-tools">
          <label>
            <span>Add a picture or video to the text</span>
            <input
              class="ga-input"
              type="file"
              accept="image/jpeg,image/png,image/svg+xml,image/gif,video/mp4"
              onchange={handleInlineMediaUpload}
            />
          </label>
        <p class="hint">
            What it adds to the text, which you can edit:
            <code>{'{{media src="..." type="image|video" align="left|center|wide|wrap" caption="..." alt="..."}}'}</code>
          </p>
          {#if inlineUploadStatus !== 'idle'}
            <p class:success={inlineUploadStatus === 'success'} class:error={inlineUploadStatus === 'error'} class="hint upload-status">
              {inlineUploadMessage}
            </p>
          {/if}
        </div>
        <MarkdownEditor bind:value={body} placeholder="Start with the note thesis, then write in Markdown..." {resolvedSlugs} />
      </section>
    </section>

    <aside class="editor-sidebar" aria-label="Publication settings">
      <section class="sidebar-card">
        <p class="eyebrow">Publishing</p>
        <div class="sidebar-label-group">
          <span>Status</span>
          <Select
            items={statusOptions}
            bind:value={status}
            name="status"
            placeholder="Draft"
          />
        </div>
        <label>
          <span>Published date</span>
          <input class="ga-input" bind:value={publishedAt} name="publishedAt" type="date" />
        </label>
      </section>

      <section class="sidebar-card">
        <p class="eyebrow">Series and cover</p>
        <label>
          <span>Series</span>
          <input class="ga-input" bind:value={series} name="series" placeholder="Optional series name" />
        </label>
        <label>
          <span>Upload a cover</span>
          <input
            class="ga-input"
            type="file"
            accept="image/jpeg,image/png,image/svg+xml,image/gif,video/mp4"
            onchange={handleCoverUpload}
          />
        </label>
        <div class="cover-fields">
          <div class="sidebar-label-group">
            <span>Cover type</span>
            <Select
              items={mediaTypeOptions}
              bind:value={mediaType}
              name="mediaType"
              placeholder="JPEG image"
            />
          </div>
          <label>
            <span>Cover address</span>
            <input class="ga-input" bind:value={image} name="image" inputmode="url" placeholder="https://.../cover.png" oninput={handleImageInputChange} />
          </label>
        </div>
        <p class="hint">Supports JPEG, PNG, SVG, GIF, and MP4. Files upload when you create the note.</p>
        {#if uploadStatus !== 'idle'}
          <p class:success={uploadStatus === 'success'} class:error={uploadStatus === 'error'} class="hint upload-status">
            {uploadMessage}
          </p>
        {/if}
      </section>

      <section class="sidebar-card checklist">
        <p class="eyebrow">Before you create it</p>
        <span class:complete={title.trim() !== ''}>Title set</span>
        <span class:complete={body.trim() !== ''}>Body set</span>
        <span class:complete={category !== ''}>Category assigned</span>
        <span class:complete={tagsValue !== ''}>Tags added</span>
      </section>

      <NoteReviewPanel {title} {takeaway} {body} />

      <button class="ga-btn ga-btn-primary ga-btn-lg" type="submit" disabled={createInFlight}>
        {createInFlight ? 'Creating...' : 'Create note'}
      </button>
    </aside>
  </form>
</main>

<style>
  .editor-shell {
    max-width: 1520px;
    margin: 0 auto;
    padding: 36px var(--gut) 6rem;
  }

  .editor-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2rem;
    align-items: end;
    border-top: var(--line-strong) solid var(--color-line-3);
    border-bottom: var(--line-std) solid var(--color-line-3);
    padding: 1.75rem 0;
  }


  h1,
  p {
    margin: 0;
  }

  h1 {
    color: var(--color-text-strong);
    font-size: 76px;
    letter-spacing: -0.035em;
  }

  .eyebrow {
    margin-bottom: 0.75rem;
    color: var(--color-text-muted);
    font-size: 16px;
  }

  .lede {
    max-width: 48rem;
    margin-top: 1rem;
    color: var(--color-text-muted);
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    min-height: 44px;
    text-decoration: underline;
  }

  .form-message {
    margin-top: 1rem;
    border: var(--line-std) solid var(--color-error);
    color: var(--color-error);
    padding: 0.875rem 1rem;
  }

  .editor-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(19rem, 24rem);
    border-bottom: var(--line-strong) solid var(--color-line-3);
  }

  .editor-main {
    border-right: var(--line-std) solid var(--color-line-3);
    padding: 2rem 2rem 2rem 0;
  }

  .status-panel {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border: var(--line-std) solid var(--color-line-3);
    background: var(--color-surface-1);
  }

  .status-panel div {
    display: grid;
    gap: 0.5rem;
    padding: 1.25rem 1.5rem;
  }

  .status-panel div + div {
    border-left: var(--line-thin) solid var(--color-line-2);
  }

  .status-panel strong {
    color: var(--color-text-strong);
    font-family: var(--site);
    font-size: clamp(1.1rem, 2vw, 1.4rem);
    line-height: 1;
  }

  .status-panel span,
  .field-label small,
  .sidebar-card span,
  .hint,
  .checklist span,
  .section-heading p {
    color: var(--color-text-muted);
    font-size: 14.5px;
  }

  .form-panel {
    margin-top: 2rem;
    border: var(--line-std) solid var(--color-line-3);
  }

  .field-row {
    display: grid;
    grid-template-columns: 13rem minmax(0, 1fr);
    border-top: var(--line-thin) solid var(--color-line-2);
  }

  .field-row:first-child {
    border-top: 0;
  }

  .field-label {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-right: var(--line-thin) solid var(--color-line-2);
    padding: 1.25rem 1.5rem;
  }

  .field-label strong {
    color: var(--color-text-strong);
    font-size: 16px;
    font-weight: 600;
  }

  textarea {
    resize: vertical;
  }

  .field-row > .ga-input,
  .tag-input {
    align-self: center;
    margin: 0.875rem 1.5rem;
  }

  /* A field doesn't stretch by itself, and 100% would leave out its margins. */
  .field-row > .ga-input {
    width: calc(100% - 3rem);
  }

  /* Position the custom Select wrapper inside a field-row */
  :global(.field-select) {
    align-self: center;
    margin: 0.875rem 1.5rem;
    width: auto;
  }

  /* Match sidebar-card label layout for divs used with the custom Select */
  .sidebar-label-group {
    display: grid;
    gap: 0.5rem;
  }

  .tag-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .tag-list input {
    min-width: 12rem;
    flex: 1;
  }

  .tag-chip {
    border: var(--line-thin) solid var(--color-line-3);
    border-radius: 0;
    background: var(--color-surface-1);
    color: var(--color-text-strong);
    cursor: pointer;
    font-size: 16px;
    min-height: 44px;
    padding: 0 12px;
  }

  .body-section {
    margin-top: 2rem;
  }

  .inline-media-tools {
    margin-bottom: 0.85rem;
    border: var(--line-thin) solid var(--color-line-2);
    background: var(--color-surface-1);
    padding: 0.85rem 1rem;
  }

  .inline-media-tools label {
    display: grid;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
  }

  .inline-media-tools code {
    display: inline-block;
    margin-top: 0.35rem;
    font-size: 14.5px;
    overflow-wrap: anywhere;
  }

  .section-heading {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.75rem;
  }

  .editor-sidebar {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    background: var(--color-surface-1);
    padding: 2rem 0 2rem 2rem;
  }

  .sidebar-card {
    display: grid;
    gap: 1rem;
    border: var(--line-std) solid var(--color-line-3);
    background: var(--color-bg);
    padding: 1.25rem;
  }

  .sidebar-card label {
    display: grid;
    gap: 0.5rem;
  }

  .cover-fields {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: minmax(0, 11rem) minmax(0, 1fr);
  }

  .hint {
    color: var(--color-text-muted);
    line-height: 1.5;
  }

  .upload-status.success {
    color: var(--color-success);
  }

  .upload-status.error {
    color: var(--color-error);
  }

  .checklist span {
    display: flex;
    justify-content: space-between;
    border-top: var(--line-thin) solid var(--color-line-1);
    padding-top: 0.75rem;
  }

  .checklist span::after {
    content: 'Open';
    color: var(--color-text-muted);
  }

  .checklist span.complete::after {
    content: 'OK';
    color: var(--color-success);
    font-weight: 600;
  }

  @media (max-width: 960px) {
    .editor-shell {
      padding: 28px var(--gut) 4rem;
    }

    h1 {
      font-size: 52px;
    }

    .editor-header,
    .editor-grid,
    .status-panel,
    .field-row {
      grid-template-columns: 1fr;
    }

    .editor-main,
    .editor-sidebar {
      border-right: 0;
      padding: 2rem 0;
    }

    .editor-sidebar {
      border-top: var(--line-std) solid var(--color-line-3);
    }

    .cover-fields {
      grid-template-columns: 1fr;
    }

    .status-panel div + div,
    .field-label {
      border-left: 0;
      border-right: 0;
    }

    .field-label {
      border-bottom: var(--line-thin) solid var(--color-line-1);
      padding-bottom: 0.75rem;
    }
  }
</style>
