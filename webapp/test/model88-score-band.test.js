import test from 'node:test';
import assert from 'node:assert/strict';
import { moneyBand, scoreBand, SCORE_BANDS, MONEY_BANDS } from '../src/ui/score-band.js';

test('scoreBand boundaries 39/40/59/60/79/80 (Model 9.0 verdict labels)', () => {
  assert.equal(scoreBand(39).id, 'problem');
  assert.equal(scoreBand(39).label, 'Not recommended');
  assert.equal(scoreBand(39).color, '#B3261E');
  assert.equal(scoreBand(39).text, '#8F1D17');
  assert.equal(scoreBand(39).bg, '#F5D9D6');

  assert.equal(scoreBand(40).id, 'watch');
  assert.equal(scoreBand(40).label, 'Possible but weak');
  assert.equal(scoreBand(40).color, '#D08A1C');

  assert.equal(scoreBand(59).id, 'watch');
  assert.equal(scoreBand(60).id, 'good');
  assert.equal(scoreBand(60).label, 'Feasible with conditions');
  assert.equal(scoreBand(60).color, '#3C7FA8');
  assert.equal(scoreBand(60).text, '#1F6E95');
  assert.equal(scoreBand(60).bg, '#DDEBF4');

  assert.equal(scoreBand(79).id, 'good');
  assert.equal(scoreBand(80).id, 'strong');
  assert.equal(scoreBand(80).label, 'Strong');
  assert.equal(scoreBand(80).color, '#1B7F4C');
  assert.equal(scoreBand(80).text, '#14603A');
  assert.equal(scoreBand(80).bg, '#DCF0E3');

  assert.equal(scoreBand(100).id, 'strong');
  assert.equal(scoreBand(0).id, 'problem');
  assert.equal(scoreBand(null).id, 'unknown');
  assert.equal(scoreBand(undefined).label, '—');
});

test('moneyBand boundaries: ≥15 Strong, 5–15 Good, 0–5 Thin, <0 Loss-making', () => {
  assert.equal(moneyBand(15).id, 'strong');
  assert.equal(moneyBand(15).word, 'Strong');
  assert.equal(moneyBand(14.99).id, 'good');
  assert.equal(moneyBand(5).id, 'good');
  assert.equal(moneyBand(4.99).id, 'watch');
  assert.equal(moneyBand(4.99).word, 'Thin');
  assert.equal(moneyBand(0).id, 'watch');
  assert.equal(moneyBand(0).word, 'Thin');
  assert.equal(moneyBand(-0.01).id, 'problem');
  assert.equal(moneyBand(-0.01).word, 'Loss-making');
  assert.equal(moneyBand(null).id, 'unknown');
});

test('score and money band tables export expected hex', () => {
  assert.equal(SCORE_BANDS.length, 4);
  assert.equal(MONEY_BANDS.length, 4);
  assert.equal(SCORE_BANDS[0].color, '#1B7F4C');
  assert.equal(MONEY_BANDS[3].word, 'Loss-making');
});
