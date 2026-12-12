import assert from 'node:assert/strict';
import fs from 'node:fs';
import { flattenQuestions, validateExam } from '../assets/js/thi-thu/data-loader.js';
import { scoreExam, normalizeWriting } from '../assets/js/thi-thu/exam-engine.js';

const read = path => JSON.parse(fs.readFileSync(path,'utf8'));
const root = './assets/data/mock-tests/';
const index = read(root+'exams/index.json');
assert.equal(index.length,30);
for (const meta of index) {
  const exam = read(meta.path);
  const previous = read(root+'archive/'+meta.id+'.json');
  assert.deepEqual(previous.sections[0].parts.flatMap(p=>p.questions.map(q=>q.audioPath)),
    exam.sections[0].parts.flatMap(p=>p.questions.map(q=>q.audioPath)));
  for (const version of [exam,previous]) {
    assert.deepEqual(validateExam(version),[]);
    const key = read(version.answerKeyPath);
    assert.equal(key.examId, meta.id);
    assert.equal(key.contentVersion, version.contentVersion);
    const answers = {};
    const questions = flattenQuestions(version);
    for (const [i,q] of questions.entries()) {
      const entry = key.answers[q.id];
      assert(entry,meta.id+q.id);
      if (q.options) assert(q.options.some(o=>o.id===entry.correctAnswer),meta.id+q.id);
      if (entry.correctAnswer != null) answers[q.id] = entry.correctAnswer;
      if (entry.acceptedAnswers) answers[q.id] = entry.acceptedAnswers[0];
      if (version===previous) continue;
      assert.equal(q.examNumber,i+1);
      if (q.gapNumber) assert(q.context.includes('（'+q.gapNumber+'）'));
      if (q.questionType==='reorder') {
        const sort = s => [...normalizeWriting(s)].sort().join('');
        for (const text of entry.acceptedAnswers) assert.equal(sort(text),sort(q.tokens.join('')),text);
        answers[q.id] = normalizeWriting(answers[q.id]);
      }
      if(q.questionType==='hanzi_from_pinyin') assert.equal(answers[q.id].length,1);
      if(meta.levelNumber===4 && i>=55 && i<65) assert.equal(q.unit,'clause');
      if(meta.levelNumber===6 && i>=50 && i<60) {
        assert.equal(q.options.length,4);
        assert.match(entry.explanation,/Sửa:/);
      }
    }
    const result = scoreExam(version,questions,key,answers);
    for(const item of result.details) if(item.isCorrect!==null) assert(item.isCorrect,meta.id+item.question.id);
  }
  if(exam.sections[2]) assert.equal(exam.sections[2].parts.flatMap(p=>p.questions).reduce((s,q)=>s+q.scoreWeight,0),100);
}
console.log('Verified 30 HSK simulations and 30 previous versions.');
