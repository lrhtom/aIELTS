import { siteText } from '../../i18n/site';
import { component, prop } from '../../react/view';
import listeningMap from '../../site/catalog/listening-map.jpg';
import type { ListeningSectionData } from '../../site/types';

type Props = {
  section: ListeningSectionData;
  mapOnly?: boolean;
  review?: boolean;
  answer?: (id: string) => string;
  onAnswer?: (id: string, value: string) => void;
};

export function OrientationFeatures({ points }: { points: ListeningSectionData['mapFeatures'] }) {
  return (
    <>
      {points?.map(({ label, x, y }, index) => (
        <text
          key={index}
          x={24 + x * 3.12}
          y={27 + y * 1.92}
          textAnchor={x < 18 ? 'start' : x > 82 ? 'end' : 'middle'}
          fontSize="10"
          fill="#294d83"
          fontWeight="600"
          stroke="white"
          strokeWidth="3"
          paintOrder="stroke"
        >
          {label}
        </text>
      ))}
    </>
  );
}

// Generated maps use percentages. Older local examples use a 360 by 240 canvas.
const ListeningMaterial = component<Props>(function ListeningMaterial(input) {
  const section = prop(input, 'section');
  const mapOnly = prop(input, 'mapOnly');
  const review = prop(input, 'review');
  const answer = prop(input, 'answer');
  const onAnswer = prop(input, 'onAnswer');
  return () => {
    const { hasMap, mapLabels, formRows, questions } = section.value;
    const percent = mapLabels?.every((point) => point.x <= 100 && point.y <= 100);
    return (
      <>
        {hasMap ? (
          <img src={listeningMap} alt={siteText.value.mapHint} style={{ maxWidth: '100%', height: 'auto' }} />
        ) : (
          Boolean(mapLabels?.length) && (
            <svg
              viewBox="0 0 360 240"
              role="img"
              aria-label={siteText.value.mapHint}
              style={{ width: '100%', maxWidth: 520, height: 'auto' }}
            >
              <rect x="2" y="2" width="356" height="236" rx="8" fill="#f6f9ff" stroke="#d1e0fb" />
              <OrientationFeatures points={section.value.mapFeatures} />
              {mapLabels?.map((point) => {
                const x = percent ? 24 + point.x * 3.12 : point.x;
                const y = percent ? 24 + point.y * 1.92 : point.y;
                return (
                  <g key={point.key} transform={'translate(' + x + ' ' + y + ')'}>
                    <circle r="15" fill="white" stroke="#344054" />
                    <text textAnchor="middle" y="5" fontSize="14" fontWeight="600" fill="#1d2939">
                      {point.key}
                    </text>
                  </g>
                );
              })}
            </svg>
          )
        )}
        {!mapOnly.value && Boolean(formRows?.length) && (
          <table className="site-table">
            <tbody>
              {formRows?.map((row, index) => (
                <tr key={index}>
                  <th scope="row">{row.label}</th>
                  <td>
                    {row.value.split(/(\[Q\d+\])/i).map((token, position) => {
                      const ref = token.match(/^\[Q(\d+)\]$/i);
                      if (!ref) return token;
                      const n = Number(ref[1]);
                      const question = questions.find((item) => item.number === n) ?? questions[n - 1];
                      if (question?.type !== 'form') return token;
                      const value = answer.value?.(question.id) ?? '';
                      if (review.value) return <strong key={position}>{value || '—'}</strong>;
                      return (
                        <input
                          key={position}
                          type="text"
                          aria-label={row.label + ' Q' + (question.number ?? n)}
                          placeholder={'Q' + (question.number ?? n)}
                          value={value}
                          style={{
                            maxWidth: '100%',
                            width: '10em',
                            background: '#f5f8ff',
                            borderBottom: '1px solid #2563d9',
                          }}
                          onChange={(event) => onAnswer.value?.(question.id, event.currentTarget.value)}
                        />
                      );
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  };
});
export default ListeningMaterial;
