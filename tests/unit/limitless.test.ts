import { describe, expect, it } from 'vitest';
import { candidateLimitless, limitlessImage, parseSearchResults } from '@/lib/limitless';

describe('страница поиска Limitless', () => {
  it('достаёт код сета и номер из ссылок на карты, без повторов', () => {
    const html = `
      <tr><td><a href="/cards/jp/MBG/3">メガゲンガーex</a></td><td><a href="/cards/jp/MBG/3"><img></a></td></tr>
      <tr><td><a href="/cards/jp/SV2a/94">ゲンガー</a></td></tr>
      <a href="/cards/jp">Japanese</a><a href="/cards/MEP/73">Mega Gengar ex</a>`;
    expect(parseSearchResults(html)).toEqual([
      { set: 'MBG', number: '3' },
      { set: 'SV2a', number: '94' },
    ]);
  });
});

const CDN = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com';

describe('адрес скана в Limitless', () => {
  it('у японской карты номер без ведущих нулей', () => {
    expect(limitlessImage({ region: 'jp', set: 'MBG', number: '003' }, 'SM')).toBe(`${CDN}/tpc/MBG/MBG_3_R_JP_SM.png`);
    expect(limitlessImage({ region: 'jp', set: 'SV2a', number: '094' }, 'LG')).toBe(`${CDN}/tpc/SV2a/SV2a_94_R_JP_LG.png`);
  });

  it('у английской — номер из трёх цифр', () => {
    expect(limitlessImage({ region: 'en', set: 'MEP', number: '73' }, 'SM')).toBe(`${CDN}/tpci/MEP/MEP_073_R_EN_SM.png`);
    expect(limitlessImage({ region: 'en', set: 'OBF', number: '125' }, 'XS')).toBe(`${CDN}/tpci/OBF/OBF_125_R_EN_XS.png`);
  });

  it('японские промо: у TCGdex «SV-P» и «M-P», у Limitless «SVP» и «MP»', () => {
    expect(limitlessImage({ region: 'jp', set: 'SV-P', number: '134' }, 'SM')).toBe(`${CDN}/tpc/SVP/SVP_134_R_JP_SM.png`);
    expect(limitlessImage({ region: 'jp', set: 'M-P', number: '001' }, 'XS')).toBe(`${CDN}/tpc/MP/MP_1_R_JP_XS.png`);
  });

  it('английские подсеты: код до двоеточия, номер — буквы и число без нулей', () => {
    expect(limitlessImage({ region: 'en', set: 'SHF:SV', number: 'SV001' }, 'SM')).toBe(`${CDN}/tpci/SHF/SHF_SV1_R_EN_SM.png`);
    expect(limitlessImage({ region: 'en', set: 'ASR', number: 'TG05' }, 'SM')).toBe(`${CDN}/tpci/ASR/ASR_TG5_R_EN_SM.png`);
    expect(limitlessImage({ region: 'en', set: 'CRZ:GG', number: 'GG01' }, 'LG')).toBe(`${CDN}/tpci/CRZ/CRZ_GG1_R_EN_LG.png`);
  });

  it('странный код сета или номер — без адреса', () => {
    expect(limitlessImage({ region: 'jp', set: '../etc', number: '1' }, 'SM')).toBeNull();
    expect(limitlessImage({ region: 'jp', set: 'MBG', number: '' }, 'SM')).toBeNull();
    expect(limitlessImage({ region: 'en', set: 'SVP', number: 'SWSH-074' }, 'SM')).toBeNull();
    expect(limitlessImage({ region: 'en', set: ':TG', number: 'TG01' }, 'SM')).toBeNull();
  });
});

describe('где искать скан кандидата', () => {
  it('японская карта TCGdex — по ID сета, он совпадает с кодом Limitless', () => {
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'M2a', setCode: null, localId: '230' })).toEqual({
      region: 'jp',
      set: 'M2a',
      number: '230',
    });
  });

  it('английская — по сокращению сета', () => {
    expect(candidateLimitless({ source: 'tcgdex', lang: 'en', setId: 'mep', setCode: 'MEP', localId: '073' })).toEqual({
      region: 'en',
      set: 'MEP',
      number: '073',
    });
  });

  it('сеты, у которых код Limitless другой: BW8a по имени сета, совпадающее написание другого сета — не брать', () => {
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'BW8a', setName: 'ライデンナックル', setCode: null, localId: '5' })).toEqual({
      region: 'jp',
      set: 'BW8n',
      number: '5',
    });
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'XY8b', setName: '赤い閃光', setCode: null, localId: '1' })?.set).toBe('XY8r');
    // «XY8b» у Limitless — «青い衝撃», а у TCGdex — «赤い閃光»: без имени сета скан был бы чужим
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'XY8b', setCode: null, localId: '1' })).toBeNull();
    // Код из самого Limitless не переводится
    expect(candidateLimitless({ source: 'limitless', lang: 'ja', setId: 'XY8b', setCode: null, localId: '1' })?.set).toBe('XY8b');
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'SV-P', setName: 'プロモカード', setCode: null, localId: '134' })?.set).toBe('SVP');
    // Сетов до BW у Limitless нет: не тратим запрос на заведомый 403
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'PCG5', setCode: null, localId: '65' })).toBeNull();
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'PMCG1', setCode: null, localId: '1' })).toBeNull();
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'BW1', setCode: null, localId: '1' })?.set).toBe('BW1');
    expect(candidateLimitless({ source: 'tcgdex', lang: 'ja', setId: 'M2', setCode: null, localId: '88' })?.set).toBe('M2');
  });

  it('тайваньской карты в Limitless нет', () => {
    expect(candidateLimitless({ source: 'tcgdex', lang: 'zh-tw', setId: 'SV2a', setCode: null, localId: '1' })).toBeNull();
  });
});
