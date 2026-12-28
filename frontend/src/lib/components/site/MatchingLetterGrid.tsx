import * as View from '../../react/view';
import './MatchingLetterGrid.css';

export interface MatrixRow {
  id: string;
  label: string;
}
type ViewProps = {
  rows: MatrixRow[];
  letters: string[];
  getAnswer: (id: string) => string;
  onAnswer: (id: string, letter: string) => void;
  reviewMode?: boolean;
  correctById?: Record<string, string>;
};
const MatchingLetterGrid = View.component<ViewProps>(function MatchingLetterGrid(__input) {
  const rows = View.prop(__input, 'rows');
  const letters = View.prop(__input, 'letters');
  const getAnswer = View.prop(__input, 'getAnswer');
  const onAnswer = View.prop(__input, 'onAnswer');
  const reviewMode = View.prop(__input, 'reviewMode', () => false);
  const correctById = View.prop(__input, 'correctById', () => undefined);
  return () => (
    <div className={View.classes('site-table-wrap', 'view-matchinglettergrid')} style={View.style('margin:8px 0;')}>
      <table className={View.classes('site-table matrix', 'view-matchinglettergrid')}>
        <thead className="view-matchinglettergrid">
          <tr className="view-matchinglettergrid">
            <th className="view-matchinglettergrid" style={View.style('min-width:48px;')} />
            {View.items(letters.value).map((letter, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {
                  <th className="view-matchinglettergrid" style={View.style('text-align:center;width:44px;')}>
                    {letter}
                  </th>
                }
              </View.Fragment>
            ))}
          </tr>
        </thead>
        <tbody className="view-matchinglettergrid">
          {View.items(rows.value).map((row, __index) => (
            <View.Fragment key={View.keyFor(row.id)}>
              {(() => {
                const current = (getAnswer.value(row.id) || '').trim().toUpperCase();
                const expected =
                  reviewMode.value && correctById.value ? (correctById.value[row.id] ?? '').trim().toUpperCase() : '';
                return (
                  <tr className="view-matchinglettergrid">
                    <th
                      scope="row"
                      className="view-matchinglettergrid"
                      style={View.style('font-weight:500;background:#fff;')}
                    >
                      {row.label}
                    </th>
                    {View.items(letters.value).map((letter, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {(() => {
                          const upper = letter.toUpperCase();
                          const checked = current === upper;
                          const isRight = reviewMode.value && checked && upper === expected;
                          const isWrong = reviewMode.value && !!expected && checked && upper !== expected;
                          const isAnswer = reviewMode.value && !checked && upper === expected;
                          return (
                            <td
                              className="view-matchinglettergrid"
                              style={View.style('text-align:center;padding:6px;')}
                            >
                              <button
                                type="button"
                                disabled={reviewMode.value}
                                aria-pressed={checked}
                                aria-label={`${row.label}: ${letter}`}
                                onClick={() => onAnswer.value(row.id, checked ? '' : letter)}
                                className={View.classes(
                                  'dot-btn',
                                  checked && 'checked',
                                  isRight && 'right',
                                  isWrong && 'wrong',
                                  isAnswer && 'answer',
                                  'view-matchinglettergrid',
                                )}
                              >
                                <span className={View.classes('dot', 'view-matchinglettergrid')} />
                              </button>
                            </td>
                          );
                        })()}
                      </View.Fragment>
                    ))}
                  </tr>
                );
              })()}
            </View.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
});
export default MatchingLetterGrid;
