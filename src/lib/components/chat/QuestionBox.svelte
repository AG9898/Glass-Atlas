<script lang="ts">
  // The question box in the chat's colours. The draft is shared, so it moves along to another page.
  import { onMount } from 'svelte';
  import { isFramed } from './arrival';
  import { conversation, isRunning } from './conversation.svelte';

  type Props = {
    onask: (question: string) => void;
    label?: string;
    /** Leaves the label to screen readers, and shows its words in the box instead. */
    hideLabel?: boolean;
  };

  let { onask, label = 'Ask the notes anything', hideLabel = false }: Props = $props();

  const id = $props.id();
  let input: HTMLInputElement;
  // Until the page's scripts run, sending the form would only reload the page.
  let ready = $state(false);
  onMount(() => (ready = true));
  // While an answer is on its way, the button stops it, unless there is another question to ask.
  const stops = $derived(conversation.draft.trim() === '' && conversation.exchanges.some(isRunning));

  export function focus() {
    input.focus();
  }

  export const hasFocus = () => document.activeElement === input;

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const question = conversation.draft.trim();
    if (!question) return input.focus();
    conversation.draft = '';
    onask(question);
  }

  function press(event: MouseEvent) {
    if (!stops) return;
    event.preventDefault(); // or it would be Ask again by the time the form is sent
    // Not the second half of a double click on Ask
    if (event.detail < 2) conversation.stop();
  }
</script>

<form onsubmit={submit}>
  <label for={id} class={{ sr: hideLabel }}>{label}</label>
  <div class="field">
    <!-- The server refuses anything longer -->
    <input
      {id}
      type="text"
      autocomplete="off"
      enterkeyhint="send"
      maxlength="2000"
      aria-describedby={ready && isFramed ? `${id}-framed` : undefined}
      placeholder={hideLabel ? label : 'Your question'}
      bind:this={input}
      bind:value={conversation.draft}
    />
    <button type={stops ? 'button' : 'submit'} disabled={!ready} onclick={press}>{stops ? 'Stop' : 'Ask'}</button>
  </div>
  <!-- In the portfolio's Glass Atlas window. Always in the page, so that nothing moves when it shows -->
  <p class="framed" id="{id}-framed">Your question opens in the full chat, in a new tab.</p>
</form>

<style>
  label {
    display: block;
    margin-bottom: 12px;
    font: 600 19px/1.3 var(--site);
  }

  label.sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .field {
    display: flex;
    padding: 6px;
    background: var(--on);
    color: var(--chat);
  }

  .field:focus-within {
    outline: 3px solid var(--on);
    outline-offset: 4px;
  }

  input {
    flex: 1;
    min-width: 0;
    height: 52px;
    padding: 0 14px;
    border: 0;
    border-radius: 0;
    background: none;
    color: inherit;
    font: 400 21px var(--site);
  }

  input:focus {
    outline: none;
  }

  input::placeholder {
    color: color-mix(in srgb, var(--chat) 72%, var(--on));
    opacity: 1;
  }

  button {
    min-width: 88px;
    padding: 0 20px;
    border: 0;
    background: var(--chat);
    color: var(--on);
    font: 600 18px var(--site);
    cursor: pointer;
  }

  button:hover {
    text-decoration: underline;
  }

  button:focus-visible {
    outline: 3px solid var(--on);
    outline-offset: -7px;
  }

  .framed {
    display: none;
    margin: 12px 0 0;
    font-size: 16px;
    line-height: 1.45;
  }

  /* Set in app.html */
  :global(html.framed) .framed {
    display: block;
  }

  @media (max-width: 899px) {
    input {
      height: 48px;
      padding: 0 10px;
      font-size: 18px;
    }

    button {
      min-width: 70px;
      padding: 0 14px;
    }
  }
</style>
