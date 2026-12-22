<script lang="ts">
  import { tick } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import {
    renderChatMessageHtml,
    formatChatLimitMessage,
    parseChatSourcesEvent,
    SUGGESTED_CHAT_PROMPT,
    type ChatSource,
  } from '$lib/utils/chat-format';
  import { canUseSpatialMotion, loadPublicGsap, type PublicGsap } from '$lib/motion';
  import { Dialog } from '$lib/components/ui';

  type ChatRole = 'user' | 'assistant';

  type ChatMessage = {
    role: ChatRole;
    content: string;
    /** Source-popup metadata for assistant messages; absent when there are no sources. */
    sources?: ChatSource[];
  };

  const PLACEHOLDER = 'Ask anything grounded in these notes…';
  const SEARCHING_MESSAGE = 'Searching notes…';
  const UNAVAILABLE_MESSAGE = 'Chat is unavailable right now. Please try again later.';

  let messages = $state<ChatMessage[]>([]);
  let input = $state('');
  let loading = $state(false);
  let error = $state('');
  let messagesViewport: HTMLDivElement | undefined;

  const EXPAND_DURATION = 0.5;
  const EXPAND_EASE = 'power3.inOut';
  const BACKDROP_FADE_DURATION = 0.3;

  let slotEl: HTMLElement | undefined;
  let rootEl: HTMLElement | undefined;
  let backdropEl = $state<HTMLElement>();
  let expandToggle: HTMLButtonElement | undefined;
  let expanded = $state(false);
  let expandAnimating = false;
  let motionRef: PublicGsap | null = null;
  let backgroundScrollLocked = false;

  /** Centered enlarged rectangle — bigger than the in-flow panel, never full screen. */
  function getExpandedTargetRect(): { top: number; left: number; width: number; height: number } {
    const width = Math.min(window.innerWidth * 0.92, 1040);
    const height = Math.min(window.innerHeight * 0.88, 900);
    return {
      width,
      height,
      top: (window.innerHeight - height) / 2,
      left: (window.innerWidth - width) / 2,
    };
  }

  /** Stops the page scrolling behind the expanded panel. Padding replaces the scrollbar so nothing shifts. */
  function setBackgroundScrollLocked(locked: boolean): void {
    const root = document.documentElement;
    root.style.paddingRight = locked ? `${window.innerWidth - root.clientWidth}px` : '';
    root.style.overflow = locked ? 'hidden' : '';
    backgroundScrollLocked = locked;
  }

  /**
   * Expands the chat into a centered fixed-position rectangle. The section stays
   * where it is in the page: `.ga-chat-slot` holds its place while it is out of
   * flow. No ancestor may keep a `transform`, or `position: fixed` would resolve
   * against that element instead of the viewport.
   */
  async function expandChat(): Promise<void> {
    if (expanded || expandAnimating || !rootEl) return;
    expandAnimating = true;

    motionRef ??= await loadPublicGsap();
    if (!motionRef || !rootEl) {
      expandAnimating = false;
      return;
    }

    const { gsap } = motionRef;
    const { top, left, width, height } = rootEl.getBoundingClientRect();

    gsap.set(rootEl, { position: 'fixed', top, left, width, height, zIndex: 51 });
    setBackgroundScrollLocked(true);
    expanded = true;
    await tick();
    // A navigation can collapse the panel while the backdrop renders.
    if (!expanded || !rootEl || !backdropEl) return;

    const target = getExpandedTargetRect();

    if (!canUseSpatialMotion(window)) {
      gsap.set(rootEl, target);
      expandAnimating = false;
      return;
    }

    gsap.from(backdropEl, { opacity: 0, duration: BACKDROP_FADE_DURATION, ease: 'power2.out' });
    gsap.to(rootEl, {
      ...target,
      duration: EXPAND_DURATION,
      ease: EXPAND_EASE,
      onComplete: () => {
        expandAnimating = false;
      },
    });
  }

  function collapseChat(): void {
    if (!expanded || expandAnimating || !rootEl || !slotEl || !motionRef) return;

    if (!canUseSpatialMotion(window)) {
      restoreCollapsedState();
      return;
    }

    expandAnimating = true;
    const { gsap } = motionRef;
    // Background scroll is locked while expanded, so the slot's viewport rect
    // is stable and is exactly where the fixed panel must land.
    const { top, left, width, height } = slotEl.getBoundingClientRect();

    if (backdropEl) {
      gsap.to(backdropEl, { opacity: 0, duration: BACKDROP_FADE_DURATION, ease: 'power2.in' });
    }
    gsap.to(rootEl, {
      top,
      left,
      width,
      height,
      duration: EXPAND_DURATION,
      ease: EXPAND_EASE,
      onComplete: restoreCollapsedState,
    });
  }

  /** Puts the section back into the page flow, stopping any animation still running. */
  function restoreCollapsedState(): void {
    if (motionRef) {
      if (backdropEl) motionRef.gsap.killTweensOf(backdropEl);
      if (rootEl) {
        motionRef.gsap.killTweensOf(rootEl);
        motionRef.gsap.set(rootEl, { clearProps: 'position,top,left,width,height,zIndex' });
      }
    }
    setBackgroundScrollLocked(false);
    expandAnimating = false;
    expanded = false;
    expandToggle?.focus({ preventScroll: true });
  }

  beforeNavigate(() => {
    if (expanded) restoreCollapsedState();
  });

  function onToggleExpand(): void {
    if (expanded) {
      collapseChat();
    } else {
      void expandChat();
    }
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!expanded || expandAnimating) return;
    event.preventDefault();
    collapseChat();
  }

  function onWindowResize(): void {
    if (!expanded || expandAnimating || !rootEl || !motionRef) return;
    motionRef.gsap.set(rootEl, getExpandedTargetRect());
  }

  $effect(() => {
    return () => {
      // Unmounting without a navigation: the scroll lock sits on <html>, so
      // Svelte's own cleanup does not undo it.
      if (rootEl) motionRef?.gsap.killTweensOf(rootEl);
      if (backgroundScrollLocked) setBackgroundScrollLocked(false);
    };
  });

  async function scrollMessagesToBottom(): Promise<void> {
    await tick();
    messagesViewport?.scrollTo({ top: messagesViewport.scrollHeight, behavior: 'auto' });
  }

  function setLastAssistantMessage(content: string): void {
    if (messages.length === 0) return;

    const lastIndex = messages.length - 1;
    const lastMessage = messages[lastIndex];
    if (!lastMessage || lastMessage.role !== 'assistant') return;

    messages = messages.map((message, index) =>
      index === lastIndex ? { ...message, content } : message,
    );
    void scrollMessagesToBottom();
  }

  /**
   * Attaches source-popup metadata to the last assistant message. Called when
   * the `{ sources }` SSE event arrives, before the answer's first text. A no-op when there is no in-flight assistant message
   * (mirrors the guard in `setLastAssistantMessage`).
   */
  function setLastAssistantSources(sources: ChatSource[]): void {
    if (messages.length === 0) return;

    const lastIndex = messages.length - 1;
    const lastMessage = messages[lastIndex];
    if (!lastMessage || lastMessage.role !== 'assistant') return;

    messages = messages.map((message, index) =>
      index === lastIndex ? { ...message, sources } : message,
    );
  }

  function extractToken(payload: unknown): string {
    if (typeof payload === 'string') return payload;

    if (typeof payload !== 'object' || payload === null) {
      return '';
    }

    const firstChoice = (payload as { choices?: unknown[] }).choices?.[0];
    if (typeof firstChoice !== 'object' || firstChoice === null) {
      return '';
    }

    const delta = (firstChoice as { delta?: unknown }).delta;
    if (typeof delta === 'object' && delta !== null) {
      const content = (delta as { content?: unknown }).content;

      if (typeof content === 'string') {
        return content;
      }

      if (Array.isArray(content)) {
        return content
          .map((part) => {
            if (typeof part !== 'object' || part === null) return '';
            return typeof (part as { text?: unknown }).text === 'string'
              ? (part as { text: string }).text
              : '';
          })
          .join('');
      }
    }

    const text = (firstChoice as { text?: unknown }).text;
    return typeof text === 'string' ? text : '';
  }

  function parseSseChunk(chunk: string): string[] {
    return chunk
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .filter((line) => line.length > 0);
  }

  /** Mutable per-stream accumulator threaded through `handleSseDataLine`. */
  type StreamState = { assistantText: string; receivedToken: boolean };

  /**
   * Handles one parsed SSE `data:` line for the in-flight assistant response.
   * Each line is either the `[DONE]` sentinel (ignored), the `{ sources }`
   * source-popup event, an OpenAI-shaped token chunk, or the last event with the
   * used notes and component, which reads as an empty token until CHAT-10A — shared by both the live-read loop and the final buffered-tail pass so the
   * two never drift out of sync.
   */
  function handleSseDataLine(dataLine: string, state: StreamState): void {
    if (dataLine === '[DONE]') return;

    let parsed: unknown = null;
    try {
      parsed = JSON.parse(dataLine);
    } catch {
      parsed = null;
    }

    if (parsed !== null) {
      const sources = parseChatSourcesEvent(parsed);
      if (sources) {
        setLastAssistantSources(sources);
        return;
      }
    }

    const token = parsed !== null ? extractToken(parsed) : dataLine;
    if (!token) return;

    if (!state.receivedToken) {
      state.assistantText = '';
      state.receivedToken = true;
    }

    state.assistantText += token;
    setLastAssistantMessage(state.assistantText);
  }

  async function onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    await sendMessage(input);
  }

  async function sendMessage(rawMessage: string): Promise<void> {
    if (loading) return;

    const message = rawMessage.trim();
    if (!message) return;

    error = '';
    input = '';
    loading = true;

    messages = [
      ...messages,
      { role: 'user', content: message },
      { role: 'assistant', content: SEARCHING_MESSAGE },
    ];
    void scrollMessagesToBottom();

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message }),
      });

      if (response.status === 429) {
        const body: unknown = await response.json().catch(() => null);
        setLastAssistantMessage(formatChatLimitMessage(body));
        // Back in the box, ready to send again later.
        input = message;
        return;
      }

      if (!response.ok) {
        throw new Error(`Chat request failed with status ${response.status}.`);
      }

      const stream = response.body;
      if (!stream) {
        throw new Error('Chat stream was empty.');
      }

      const reader = stream.getReader();
      const decoder = new TextDecoder();

      let buffer = '';
      const state: StreamState = { assistantText: '', receivedToken: false };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const eventBlock of events) {
          for (const dataLine of parseSseChunk(eventBlock)) {
            handleSseDataLine(dataLine, state);
          }
        }
      }

      for (const dataLine of parseSseChunk(buffer)) {
        handleSseDataLine(dataLine, state);
      }

      if (!state.receivedToken) {
        setLastAssistantMessage('No response returned.');
      }
    } catch (err: unknown) {
      console.error('[chat]', err);
      error = UNAVAILABLE_MESSAGE;
      setLastAssistantMessage('Unable to load a response right now.');
      setLastAssistantSources([]);
    } finally {
      loading = false;
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} onresize={onWindowResize} />

<div class="ga-chat-slot" bind:this={slotEl}>
  {#if expanded}
    <div
      class="ga-chat-backdrop"
      role="presentation"
      bind:this={backdropEl}
      onclick={collapseChat}
    ></div>
  {/if}
  <section
    class="ga-chat"
    class:ga-chat--expanded={expanded}
    bind:this={rootEl}
  >
    <header class="ga-chat__header">
      <div class="ga-chat__header-text">
        <p class="ga-chat__label">Grounded Chat</p>
        <p class="ga-chat__hint">Answers stream from the note index only.</p>
      </div>
      <button
        type="button"
        class="ga-chat__expand-toggle ga-focus-ring"
        aria-expanded={expanded}
        aria-label={expanded ? 'Collapse chat' : 'Expand chat'}
        title={expanded ? 'Collapse chat' : 'Expand chat'}
        bind:this={expandToggle}
        onclick={onToggleExpand}
      >
        {#if expanded}
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M14 6.5H9.5V2M9.5 6.5 14 2M2 9.5h4.5V14M6.5 9.5 2 14" stroke="currentColor" stroke-width="1.5" />
          </svg>
        {:else}
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M9.5 2H14v4.5M14 2 9.5 6.5M6.5 14H2V9.5M2 14l4.5-4.5" stroke="currentColor" stroke-width="1.5" />
          </svg>
        {/if}
      </button>
    </header>

    <div class="ga-chat__messages" role="log" aria-live="polite" bind:this={messagesViewport}>
      {#if messages.length === 0}
        <div class="ga-chat__empty">
          <p class="ga-chat__empty-text">Ask a question to begin a grounded search.</p>
          <button
            type="button"
            class="ga-chat__suggestion ga-focus-ring"
            disabled={loading}
            onclick={() => void sendMessage(SUGGESTED_CHAT_PROMPT)}
          >
            <span class="ga-chat__suggestion-eyebrow">Try it</span>
            <span class="ga-chat__suggestion-text">{SUGGESTED_CHAT_PROMPT}</span>
          </button>
        </div>
      {:else}
        {#each messages as message}
          <article class="ga-chat__message" class:ga-chat__message--assistant={message.role === 'assistant'}>
            <p class="ga-chat__message-label">{message.role === 'user' ? 'You' : 'Atlas'}</p>
            <p class="ga-chat__message-content">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              {@html renderChatMessageHtml(message.content)}
            </p>
            {#if message.sources && message.sources.length > 0}
              {@const sources = message.sources}
              <div class="ga-chat__source-control">
                <Dialog
                  title="Sources"
                  description="Notes referenced in this answer."
                  triggerClass="ga-chat__source-trigger"
                  closeText="Close"
                >
                  {#snippet trigger()}
                    Sources <span class="ga-chat__source-count">({sources.length})</span>
                  {/snippet}
                  {#snippet children()}
                    <ul class="ga-chat__source-list">
                      {#each sources as source (source.slug)}
                        <li class="ga-chat__source-item">
                          <a href={`/notes/${source.slug}`} class="ga-chat__source-title">{source.title}</a>
                          <p class="ga-chat__source-snippet">
                            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                            {@html source.snippet}
                          </p>
                        </li>
                      {/each}
                    </ul>
                  {/snippet}
                </Dialog>
              </div>
            {/if}
          </article>
        {/each}
      {/if}
    </div>

    {#if error}
      <p class="ga-chat__error" role="status">{error}</p>
    {/if}

    <form class="ga-chat__composer" onsubmit={onSubmit}>
      <label class="ga-chat__sr-only" for="chat-input">Ask grounded question</label>
      <input
        id="chat-input"
        class="ga-chat__input ga-focus-ring"
        type="text"
        placeholder={PLACEHOLDER}
        bind:value={input}
        disabled={loading}
        autocomplete="off"
      />
      <button class="ga-chat__submit" type="submit" disabled={loading || input.trim().length === 0}>
        {loading ? 'Sending' : 'Send'}
      </button>
    </form>
  </section>
</div>

<style>
  .ga-chat {
    display: grid;
    grid-template-rows: auto 1fr auto;
    gap: 0;
    border: var(--line-std) solid var(--color-line-3);
    background: var(--color-surface-1);
    inline-size: 100%;
    block-size: 100%;
  }

  /* Carries the size, so the page keeps the space while the chat is expanded. */
  .ga-chat-slot {
    inline-size: min(100%, 790px);
    block-size: 770px;
  }

  .ga-chat__header {
    border-bottom: var(--line-thin) solid var(--color-line-2);
    padding: 0.9rem 1rem;
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: start;
    gap: 0.75rem;
  }

  .ga-chat__header-text {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .ga-chat__expand-toggle {
    inline-size: 1.9rem;
    block-size: 1.9rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: var(--line-thin) solid var(--color-line-2);
    border-radius: 0;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .ga-chat__expand-toggle:hover {
    color: var(--color-text-strong);
    border-color: var(--color-line-3);
  }

  .ga-chat__expand-toggle svg {
    inline-size: 0.85rem;
    block-size: 0.85rem;
  }

  .ga-chat--expanded {
    box-shadow: none;
  }

  /*
   * Scrim color mirrors `.ga-dialog-overlay` in app.css. It sits below the
   * sources Dialog (overlay z-index 60) so sources opened from the expanded
   * panel stack above it.
   */
  .ga-chat-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: color-mix(in srgb, var(--night) 60%, transparent);
  }

  .ga-chat__label {
    margin: 0;
    font-family: var(--site);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  .ga-chat__hint {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.4;
    color: var(--color-text);
  }

  .ga-chat__messages {
    overflow: auto;
    display: grid;
    align-content: start;
    min-height: 0;
    scrollbar-gutter: stable both-edges;
  }

  .ga-chat__empty {
    display: grid;
    gap: 0.85rem;
    justify-items: start;
    padding: 1rem;
    border-bottom: var(--line-thin) solid var(--color-line-1);
  }

  .ga-chat__empty-text {
    margin: 0;
    color: var(--color-text-muted);
    font-size: 0.95rem;
  }

  .ga-chat__suggestion {
    display: grid;
    gap: 0.25rem;
    justify-items: start;
    padding: 0.6rem 0.85rem;
    border: var(--line-thin) solid var(--color-line-2);
    border-radius: 0;
    background: var(--color-surface-2);
    color: var(--color-text);
    font-family: var(--site);
    font-size: 0.92rem;
    line-height: 1.4;
    text-align: left;
    cursor: pointer;
  }

  .ga-chat__suggestion:hover {
    border-color: var(--color-line-3);
    color: var(--color-text-strong);
  }

  .ga-chat__suggestion:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .ga-chat__suggestion-eyebrow {
    font-family: var(--site);
    font-size: 0.6rem;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  .ga-chat__suggestion-text {
    display: block;
  }

  .ga-chat__message {
    display: grid;
    gap: 0.35rem;
    padding: 0.9rem 1rem;
    border-bottom: var(--line-thin) solid var(--color-line-1);
    background: var(--color-surface-2);
  }

  .ga-chat__message--assistant {
    background: var(--color-surface-1);
  }

  .ga-chat__message-label {
    margin: 0;
    font-family: var(--site);
    font-size: 0.64rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  .ga-chat__message-content {
    margin: 0;
    color: var(--color-text);
    font-size: 0.98rem;
    line-height: 1.6;
    white-space: pre-wrap;
  }

  .ga-chat__message-content :global(em) {
    font-style: italic;
  }

  .ga-chat__message-content :global(.ga-chat__note-link) {
    color: var(--color-accent-500);
    text-decoration: underline;
    text-underline-offset: 0.12em;
  }

  .ga-chat__source-control {
    display: flex;
    justify-content: flex-start;
  }

  /*
   * Overrides the Dialog wrapper's trigger button via the `triggerClass`
   * prop. The element is rendered inside `Dialog.svelte`'s own template, so
   * scoped styles here cannot reach it without `:global` — same
   * trigger-override pattern documented for `Select.svelte` in
   * docs/CONVENTIONS.md.
   */
  :global(.ga-chat__source-trigger) {
    min-height: 1.65rem;
    padding: 0.2rem 0.6rem;
    font-size: 0.62rem;
    letter-spacing: 0.08em;
    color: var(--color-text-muted);
    border-color: var(--color-line-2);
  }

  :global(.ga-chat__source-trigger:hover) {
    color: var(--color-text-strong);
    border-color: var(--color-line-3);
  }

  :global(.ga-chat__source-count) {
    color: var(--color-text-muted);
  }

  .ga-chat__source-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 1rem;
  }

  .ga-chat__source-item {
    padding-bottom: 1rem;
    border-bottom: var(--line-thin) solid var(--color-line-1);
  }

  .ga-chat__source-item:last-child {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .ga-chat__source-title {
    display: block;
    margin: 0 0 0.35rem;
    color: var(--color-accent-700);
    font-family: var(--his);
    font-size: 0.85rem;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.12em;
  }

  .ga-chat__source-snippet {
    margin: 0;
    font-family: var(--his);
    color: var(--color-text);
    font-size: 0.88rem;
    line-height: 1.55;
  }

  .ga-chat__error {
    margin: 0;
    padding: 0.7rem 1rem;
    border-top: var(--line-thin) solid var(--color-line-2);
    border-bottom: var(--line-thin) solid var(--color-line-2);
    color: var(--color-error);
    font-family: var(--site);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    background: color-mix(in srgb, var(--color-error) 8%, transparent);
  }

  .ga-chat__composer {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.75rem;
    align-items: end;
    border-top: var(--line-thin) solid var(--color-line-2);
    padding: 0.9rem 1rem 1rem;
  }

  .ga-chat__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .ga-chat__input {
    width: 100%;
    min-height: 2.5rem;
    border: 0;
    border-bottom: var(--line-std) solid var(--color-line-3);
    background: transparent;
    color: var(--color-text-strong);
    font-family: var(--site);
    font-size: 1rem;
    line-height: 1.5;
    padding: 0.4rem 0;
  }

  .ga-chat__input::placeholder {
    color: var(--color-text-muted);
  }

  .ga-chat__submit {
    min-height: 2.5rem;
    padding: 0.5rem 0.9rem;
    border: var(--line-std) solid var(--color-line-3);
    border-radius: 0;
    background: var(--color-accent-100);
    color: var(--color-text-strong);
    font-family: var(--site);
    font-size: 0.7rem;
    font-weight: 600;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .ga-chat__submit:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  @media (max-width: 900px) {
    .ga-chat-slot {
      inline-size: 100%;
      block-size: min(770px, calc(100vh - 13rem));
    }

    .ga-chat__composer {
      grid-template-columns: 1fr;
      align-items: stretch;
    }

    .ga-chat__submit {
      width: 100%;
    }
  }
</style>
