<!--
  The site's mark, two small panes that overlap, sliding over each other while an answer is on its way.
  The words beside it, or the live region, say so to screen readers.
-->
<i aria-hidden="true"></i>

<style>
  i {
    position: relative;
    display: inline-block;
    flex: none;
    width: 30px;
    height: 18px;
  }

  i::before,
  i::after {
    content: '';
    position: absolute;
    width: 18px;
    height: 13px;
    animation: pass 1.1s ease-in-out infinite alternate;
  }

  i::before {
    --to: 12px;
    top: 0;
    left: 0;
    background: var(--chat-topic-amber);
  }

  i::after {
    --to: -12px;
    right: 0;
    bottom: 0;
    background: var(--chat-topic-blue);
  }

  @keyframes pass {
    to {
      transform: translateX(var(--to));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    i::before,
    i::after {
      animation: none;
    }
  }
</style>
