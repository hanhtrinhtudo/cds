import assert from "node:assert/strict";
import {analyzeRemediation,compareRemediation,validExamAnswers} from "../src/utils/remediation";
const qs=[{id:"q1",topicId:"t1",questionText:"Q1",options:["A","B"],correctAnswers:[0],explanation:"A đúng"},{id:"q2",topicId:"t1",questionText:"Q2",options:["A","B"],correctAnswers:[1],explanation:"B đúng"},{id:"q3",topicId:"t2",questionText:"Q3",options:["A","B"],correctAnswers:[0],explanation:"A đúng"}];
const a=analyzeRemediation({q1:[1],q2:[1],q3:[0]},qs,[{id:"t1",title:"Chuyên đề 1"}]);
assert.equal(a.wrongAnswers.length,1);assert.equal(a.wrongAnswers[0].explanation,"A đúng");assert.deepEqual(a.weakTopics.map(x=>x.topicId),["t1"]);assert.deepEqual(a.recommendations[0].questionIds,["q1"]);
assert.equal(validExamAnswers({q1:[0]},qs),true);assert.equal(validExamAnswers({bad:[0]},qs),false);assert.equal(validExamAnswers({q1:[0,0]},qs),false);assert.equal(validExamAnswers({q1:[2]},qs),false);
assert.deepEqual(compareRemediation({id:"a",score:5,classification:"Đạt"},{id:"b",score:8,classification:"Giỏi"}).delta,3);
console.log("PASS Phase04 wrong-answer/explanation/weak-topic/recommendation/answer-validation/before-after");
