<script lang="ts">
  export interface MatrixRow {
    id: string;
    label: string;
  }

  let {
    rows,
    letters,
    getAnswer,
    onAnswer,
    reviewMode = false,
    correctById = undefined,
  }: {
    rows: MatrixRow[];
    letters: string[];
    getAnswer: (id: string) => string;
    onAnswer: (id: string, letter: string) => void;
    reviewMode?: boolean;
    correctById?: Record<string, string>;
  } = $props();
</script>

<div class="site-table-wrap" style="margin:8px 0;">
  <table class="site-table matrix">
    <thead>
      <tr>
        <th style="min-width:48px;"></th>
        {#each letters as letter}
          <th style="text-align:center;width:44px;">{letter}</th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each rows as row (row.id)}
        {@const current = (getAnswer(row.id) || '').trim().toUpperCase()}
        {@const expected = reviewMode && correctById ? (correctById[row.id] ?? '').trim().toUpperCase() : ''}
        <tr>
          <th scope="row" style="font-weight:500;background:#fff;">{row.label}</th>
          {#each letters as letter}
            {@const upper = letter.toUpperCase()}
            {@const checked = current === upper}
            {@const isRight = reviewMode && checked && upper === expected}
            {@const isWrong = reviewMode && !!expected && checked && upper !== expected}
            {@const isAnswer = reviewMode && !checked && upper === expected}
            <td style="text-align:center;padding:6px;">
              <button
                type="button"
                class="dot-btn"
                class:checked
                class:right={isRight}
                class:wrong={isWrong}
                class:answer={isAnswer}
                disabled={reviewMode}
                aria-pressed={checked}
                aria-label={`${row.label}: ${letter}`}
                onclick={() => onAnswer(row.id, checked ? '' : letter)}
              >
                <span class="dot"></span>
              </button>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .dot-btn {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 999px;
    border: 1px solid #d0d5dd;
    background: #fff;
  }
  .dot-btn:hover:enabled { border-color: #2563d9; }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: transparent;
  }
  .dot-btn.checked { border-color: #2563d9; background: #eff4ff; }
  .dot-btn.checked .dot { background: #2563d9; }
  .dot-btn.right { border-color: #067647; background: #ecfdf3; }
  .dot-btn.right .dot { background: #067647; }
  .dot-btn.wrong { border-color: #b42318; background: #fef3f2; }
  .dot-btn.wrong .dot { background: #b42318; }
  .dot-btn.answer { border-color: #067647; border-style: dashed; }
</style>
