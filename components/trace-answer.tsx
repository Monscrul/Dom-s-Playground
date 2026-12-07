import { choiceLetter, modeLabels, type PublicQuestion } from '@/lib/model';

type AnswerQuestion = Pick<PublicQuestion, 'id' | 'choices' | 'multiple' | 'answerLabel' | 'comparison'>;

export function TraceAnswer({ question, answer, rows, onChange }: {
  question: AnswerQuestion; answer: string; rows: number; onChange: (answer: string) => void;
}) {
  const { choices } = question;
  if (choices) {
    const selected = answer.split(' ');
    return <fieldset className="stack pad">
      <legend>{question.multiple ? 'Select all that apply' : 'Select one answer'}</legend>
      {choices.map((choice, index) => {
        const letter = choiceLetter(index);
        return <label className="check" key={letter}>
          <input type={question.multiple ? 'checkbox' : 'radio'} name={question.id}
            checked={selected.includes(letter)} onChange={event => {
              const checked = event.target.checked;
              const next = choices.map((_, i) => choiceLetter(i)).filter(value =>
                value === letter ? checked : selected.includes(value));
              onChange(question.multiple ? next.join(' ') : letter);
            }} />
          <span>{letter}. {choice}</span>
        </label>;
      })}
    </fieldset>;
  }
  return <>
    <label className="field"><span>{question.answerLabel ?? 'Your output'}</span>
      <textarea className="mono" rows={rows} value={answer} onChange={event => onChange(event.target.value)}
        spellCheck={false} autoCapitalize="off" placeholder={question.answerLabel ? undefined : 'Type the program’s output'} />
    </label>
    <p className="muted small-text">{question.answerLabel ? 'One final newline is optional.' : modeLabels[question.comparison]}</p>
  </>;
}

export function showTraceAnswer(question: AnswerQuestion, answer: string) {
  return question.choices
    ? question.choices.flatMap((choice, index) => {
      const letter = choiceLetter(index);
      return answer.split(' ').includes(letter) ? [letter + '. ' + choice] : [];
    }).join('\n')
    : answer;
}
