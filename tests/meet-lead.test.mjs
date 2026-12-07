// A meeting's line on 議程 and 現在開會中 (Jay 12-03: it read 「上午9:00」): its business, past a time
// and a bare heading. Real 事由 from 立法院's agenda, 12-07.
import test from 'node:test';
import assert from 'node:assert/strict';
import { meetLead } from '../public/lib/agenda.mjs';

test('a meeting’s line is its business, never its time or a bare heading', () => {
  assert.equal(meetLead('上午9:00\n一、邀請中央研究院院長陳建仁列席報告業務概況，並備質詢。\n二、審查116年度中央政府總預算案'), '一、邀請中央研究院院長陳建仁列席報告業務概況，並備質詢。');
  assert.equal(meetLead('上午9時至10時\n審查「國家金融安定基金設置及管理條例」3案：\n一、繼續審查本院委員郭國文等18人擬具'), '審查「國家金融安定基金設置及管理條例」3案：');
  assert.equal(meetLead('一、繼續審查\n(一)委員柯志恩等18人擬具「偏遠地區學校教育發展條例第八條條文修正草案」案。\n(二)委員魯明哲等24人'), '審查委員柯志恩等18人擬具「偏遠地區學校教育發展條例第八條條文修正草案」案。');
  assert.equal(meetLead('討論提綱\n一、立法委員選制、席次與選區劃分應否調整？'), '立法委員選制、席次與選區劃分應否調整？');
  assert.equal(meetLead('議案協商'), '議案協商');
  assert.equal(meetLead('上午9:00'), '上午9:00');
});
