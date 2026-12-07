// A purpose copied onto the wrong bill (Jay 12-03): 立法院's data gave 廖偉翔's 總統副總統選舉罷免法
// bill the 案由 of 廖先翔's 教師待遇條例 bill, filed the same day, so the law's card read 「為了健全教師
// 待遇制度…」. The purpose stays on the bill whose law it names; a package (one sponsor, several laws,
// one purpose) keeps it on each; a withdrawal's notice is never a purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { strayAbouts, aboutOf } from '../public/lib/bills.mjs';

const teach = '為了健全教師待遇制度，明確將鐘點費納入教師待遇範圍，並授權中央主管機關訂定全國一…';
test('a purpose on another sponsor’s bill to a law it doesn’t name is left blank', () => {
  const bills = [
    { id: '1', by: '本院委員廖先翔等16人', laws: ['01747'], names: ['教師待遇條例'], a: teach },
    { id: '2', by: '本院委員廖偉翔等17人', laws: ['04318'], names: ['總統副總統選舉罷免法'], a: teach },
    { id: '3', by: '本院委員范雲等17人', laws: ['04318'], names: ['總統副總統選舉罷免法'], a: '為了完善青年選舉權' }
  ];
  assert.deepEqual(strayAbouts(bills).map(b => b.a), [teach, '', '為了完善青年選舉權']);
});

test('one sponsor’s package keeps its purpose on every law', () => {
  const why = '為了因應國內少子女化之挑戰，建構安心懷孕友善生養之環境';
  const bills = [
    { id: '1', by: '本院委員沈伯洋等16人', laws: ['a'], names: ['性別平等工作法'], a: why },
    { id: '2', by: '本院委員沈伯洋等16人', laws: ['b'], names: ['志願士兵服役條例'], a: why }
  ];
  assert.deepEqual(strayAbouts(bills).map(b => b.a), [why, why]);
});

test('a withdrawal’s notice is never a purpose', () => {
  assert.equal(aboutOf('擬撤回前提之「總統副總統選舉罷免法第十三條條文修正草案」案，並自行通知其他共同提案人及連署人。'), '');
  assert.equal(strayAbouts([{ id: '1', laws: ['x'], names: ['刑法'], a: '並自行通知其他共同提案人及連署人' }])[0].a, '');
});
