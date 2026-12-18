export const asia = {
  // https://www.ana.co.jp/en/jp/guide/prepare/airport-guide/domestic/hnd_transit/
  // https://www.jal.co.jp/jp/en/inter/airport/hnd/info/
  HND: {
    domestic: { JL: '1', NU: '1', BC: '1', '7G': '1', NH: '2', HD: '2', '6J': '2' },
    international: { JL: '3' }, // ANA international flights use both 2 and 3.
  },
  // https://www.airport.kr/ap_en/1408/subview.do
  // https://www.airport.kr/ap_en/1439/subview.do
  ICN: {
    all: {
      '7C': '1', YP: '1', ZE: '1',
      BX: '2', DL: '2', GA: '2', KE: '2', KL: '2', LJ: '2', OZ: '2', RS: '2',
    },
  },
  // https://www.kansai-airport.or.jp/en/flight/airlines
  KIX: {
    all: {
      '3U': '1', AA: '1', AC: '1', AF: '1', AI: '1', AY: '1', BA: '1', BR: '1',
      CA: '1', CI: '1', CX: '1', CZ: '1', DL: '1', EK: '1', EY: '1', FM: '1',
      GK: '1', JL: '1', JX: '1', KE: '1', KL: '1', LH: '1', MU: '1', NH: '1',
      NU: '1', NZ: '1', OZ: '1', QF: '1', QR: '1', SQ: '1', TG: '1', UA: '1',
      '7C': '2', '9C': '2', MM: '2',
    },
  },
  // https://www.narita-airport.jp/en/flight/airline-search/
  NRT: {
    all: {
      AC: '1', AI: '1', CA: '1', EY: '1', KE: '1', LX: '1', MM: '1', NH: '1',
      SQ: '1', UA: '1', AA: '2', CX: '2', JL: '2', MU: '2', GK: '3', IJ: '3',
    },
  },
  // https://www.taoyuan-airport.com/airlines?lang=en
  TPE: { all: { RF: '1', BR: '2', BX: '2', HX: '2', NH: '2' } },
};
