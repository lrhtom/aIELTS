import data from './catalog/papers.json';
import { copyPractice } from './bank';
import type { ExtendedSiteState, ListeningSectionData, ReadingPassageData } from './types';

export type PaperSkill = 'reading' | 'listening';

export const papers = data as {
  reading: { title: string; parts: ReadingPassageData[] };
  listening: { title: string; parts: ListeningSectionData[] };
};

// Labels follow the Westbrook orientation transcript. Do not include solutions.
const [survey,campus]=papers.listening.parts
if(survey && !survey.formRows) survey.formRows=survey.questions.map((item,index)=>{
 const [label,...blank]=item.prompt.split(':')
 return {label:label!,value:blank.join(':').trim().replace(/_+/,'[Q'+(item.number??index+1)+']')}
})
if(campus && !campus.mapLabels)campus.mapLabels=Array.from('ABCDEFGHIJ',(key,index)=>({key,label:key,x:10+20*(index%5),y:index<5?25:75}))

export function startPaper(state: ExtendedSiteState, skill: PaperSkill) {
  const paperId = crypto.randomUUID();
  const createdAt = Date.now();
  function duplicate<T extends ReadingPassageData | ListeningSectionData>(part: T) {
    return { ...copyPractice(part), paperId, createdAt, source: 'local' as const };
  }
  if (skill === 'reading') {
    state.readingPassages.unshift(...papers.reading.parts.map(duplicate));
  } else {
    state.listeningSections.unshift(...papers.listening.parts.map(duplicate));
  }
  return '/' + skill + '?bankId=' + paperId;
}
