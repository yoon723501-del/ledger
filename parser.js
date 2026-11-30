/*
 * 가계부 문자/알림 파서
 * 브라우저(PWA)와 Google Apps Script 양쪽에서 그대로 사용합니다.
 * Apps Script에는 이 파일 내용을 "Parser.gs"로 복사해 넣으세요.
 */

var LEDGER_CATEGORIES = {
  expense: ['식비', '카페·간식', '편의점·마트', '교통', '쇼핑', '주거·공과금', '통신·구독', '의료', '문화·여가', '교육', '경조사', '기타'],
  income: ['급여', '용돈', '환급·취소', '이자', '기타수입']
};

// 위에서부터 먼저 맞는 카테고리를 사용합니다.
var LEDGER_KEYWORDS = [
  ['카페·간식', /스타벅스|STARBUCKS|커피|카페|투썸|이디야|메가엠지씨|메가커피|빽다방|컴포즈|할리스|폴바셋|베이커리|파리바게|뚜레쥬르|배스킨|설빙|던킨|공차/i],
  ['편의점·마트', /GS25|지에스25|씨유|CU\b|세븐일레븐|이마트24|편의점|이마트|홈플러스|롯데마트|코스트코|트레이더스|노브랜드|마트/i],
  ['식비', /배달의민족|배민|요기요|쿠팡이츠|식당|김밥|치킨|피자|버거|맥도날드|롯데리아|맘스터치|분식|국밥|한식|중식|일식|고기|떡볶이|서브웨이|도시락|반점|횟집|족발/i],
  ['교통', /택시|카카오T|카카오모빌리티|티머니|코레일|KTX|SRT|버스|지하철|주유|오일뱅크|SK에너지|GS칼텍스|S-OIL|주차|하이패스|쏘카|따릉이/i],
  ['통신·구독', /SKT|SK텔레콤|KT\b|LG유플러스|LGU|넷플릭스|NETFLIX|유튜브|YOUTUBE|APPLE|애플|GOOGLE|구글|멜론|스포티파이|SPOTIFY|티빙|웨이브|와우멤버십|디즈니/i],
  ['의료', /병원|의원|약국|치과|한의원|안과|피부과/],
  ['주거·공과금', /관리비|전기요금|도시가스|가스|수도|월세|한전/],
  ['문화·여가', /CGV|메가박스|롯데시네마|영화|노래|PC방|피씨방|볼링|헬스|교보문고|예스24|알라딘|야놀자|여기어때|호텔/i],
  ['쇼핑', /쿠팡|11번가|G마켓|지마켓|옥션|무신사|네이버페이|SSG|올리브영|다이소|에이블리|지그재그|29CM|위메프|티몬|아울렛|백화점/i],
  ['교육', /학원|교육|클래스|인프런|패스트캠퍼스/]
];

var LEDGER_BRAND_RE = /(KB국민|국민|신한|삼성|현대|롯데|하나|우리|BC|비씨|NH농협|농협|NH|씨티|카카오뱅크|카카오페이|토스뱅크|토스|케이뱅크|IBK|기업|SC제일|새마을|우체국|KB)/;
var LEDGER_BRAND_ALIAS = { '국민': 'KB국민', 'KB': 'KB국민', '비씨': 'BC', '농협': 'NH농협', 'NH': 'NH농협', '기업': 'IBK' };

function ledgerPad2(n) { return (n < 10 ? '0' : '') + n; }

function ledgerFormatDate(d) {
  return d.getFullYear() + '-' + ledgerPad2(d.getMonth() + 1) + '-' + ledgerPad2(d.getDate()) +
    ' ' + ledgerPad2(d.getHours()) + ':' + ledgerPad2(d.getMinutes());
}

/** 문자 한 통을 분석합니다. 거래 문자가 아니면 null. */
function parseLedgerSms(text, now, rules) {
  now = now ? new Date(now) : new Date();
  var raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  if (!raw) return null;
  if (/\(광고\)|무료\s*수신\s*거부|결제\s*예정|청구\s*금액|명세서|납부\s*안내|인증\s*번호/.test(raw)) return null;

  var t = raw.replace(/\[\s*Web\s*발신\s*\]/gi, '').replace(/[ \t]+/g, ' ').trim();
  var cancel = /취소/.test(t);
  var hasOut = /승인|결제|출금|사용|이체|지급/.test(t);
  var hasIn = /입금/.test(t);
  if (!cancel && !hasOut && !hasIn) return null;

  var amount = ledgerPickAmount(t);
  if (!amount) return null;

  var type = (cancel || (hasIn && !/출금|승인|결제/.test(t))) ? 'income' : 'expense';

  var dm = t.match(/(\d{1,2})[\/.\-](\d{1,2})\s*(\d{1,2}):(\d{2})/);
  var date = now;
  if (dm) {
    var y = now.getFullYear();
    date = new Date(y, +dm[1] - 1, +dm[2], +dm[3], +dm[4]);
    if (date.getTime() - now.getTime() > 2 * 86400000) date = new Date(y - 1, +dm[1] - 1, +dm[2], +dm[3], +dm[4]);
  }

  var merchant = ledgerPickMerchant(t, dm);
  var account = ledgerPickAccount(t);
  var inst = t.match(/할부\s*(\d+)\s*개월/);

  var entry = {
    date: ledgerFormatDate(date),
    type: type,
    amount: amount,
    merchant: merchant,
    account: account,
    memo: cancel ? '승인취소' : (inst ? '할부 ' + inst[1] + '개월' : ''),
    source: 'sms',
    raw: raw
  };
  entry.category = guessLedgerCategory(entry, rules, cancel);
  return entry;
}

function ledgerPickAmount(t) {
  var re = /(\d{1,3}(?:,\d{3})+|\d+)(\s*원)?/g, m, best = null;
  while ((m = re.exec(t))) {
    var s = m.index;
    var prevCh = t.charAt(s - 1), nextCh = t.charAt(s + m[1].length);
    var hasWon = !!m[2];
    if (/[\/:\-*.]/.test(prevCh) || /[\/:\-*.]/.test(nextCh)) continue;      // 날짜·시간·계좌·카드번호
    if (/누적|잔액|잔고|한도|포인트|적립/.test(t.slice(Math.max(0, s - 6), s))) continue;
    if (!hasWon && /[A-Za-z가-힣(]/.test(prevCh)) continue;                 // 삼성1234, (1234)
    var v = parseInt(m[1].replace(/,/g, ''), 10);
    if (!v) continue;
    var score = hasWon ? 3 : (m[1].indexOf(',') >= 0 ? 2 : (m[1].length >= 3 ? 1 : 0));
    if (!score) continue;
    if (!best || score > best.score) best = { v: v, score: score };
  }
  return best ? best.v : 0;
}

function ledgerPickMerchant(t, dm) {
  var seg;
  if (dm) seg = t.slice(dm.index + dm[0].length);
  else {
    var nl = t.indexOf('\n');
    seg = nl >= 0 ? t.slice(nl + 1) : t;
    seg = seg.replace(/\S*(카드|뱅크|은행)\S*/g, ' ');
  }
  seg = seg
    .replace(/(누적|잔액|잔고|한도|포인트|적립)\s*:?\s*[\d,]+\s*원?/g, ' ')
    .replace(/\d[\d*]*[\-*][\d*\-]+/g, ' ')                     // 계좌·카드 마스킹
    .replace(/[\d,]+\s*원/g, ' ')
    .replace(/(^|\s)[\d,]{3,}(?=\s|$)/g, ' ')
    .replace(/[가-힣A-Za-z]\*+[가-힣A-Za-z]*님?/g, ' ')            // 홍*동
    .replace(/(체크카드|신용카드|체크)?\s*(승인취소|취소|승인|출금|입금|결제|사용|일시불|할부\s*\d*\s*(개월)?)/g, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/[|·•]/g, '\n')
    .replace(/[ \t]+/g, ' ');
  var lines = seg.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i].replace(/^[\s,:\-]+|[\s,:\-]+$/g, '');
    if (l && !/^\d+$/.test(l)) return l.slice(0, 40);
  }
  return '';
}

function ledgerPickAccount(t) {
  var m = t.match(LEDGER_BRAND_RE);
  if (!m) return '';
  var b = LEDGER_BRAND_ALIAS[m[1]] || m[1];
  if (/뱅크|페이/.test(b)) return b;
  return /카드|승인/.test(t) ? b + '카드' : b;
}

/** rules: [{keyword, category}] — 사용자가 직접 바꾼 분류가 기본 규칙보다 우선합니다. */
function guessLedgerCategory(entry, rules, cancel) {
  var name = entry.merchant || '';
  if (cancel) return '환급·취소';
  var best = null;
  (rules || []).forEach(function (r) {
    if (r && r.keyword && name.indexOf(r.keyword) >= 0 && (!best || r.keyword.length > best.keyword.length)) best = r;
  });
  if (best) return best.category;
  if (entry.type === 'income') {
    if (/급여|월급|상여|SALARY/i.test(name)) return '급여';
    if (/이자|결산/.test(name)) return '이자';
    return '기타수입';
  }
  for (var i = 0; i < LEDGER_KEYWORDS.length; i++) {
    if (LEDGER_KEYWORDS[i][1].test(name)) return LEDGER_KEYWORDS[i][0];
  }
  return '기타';
}

/** 같은 거래가 문자와 앱 알림으로 두 번 들어오는 것을 막는 키 */
function ledgerDupKey(e) {
  return String(e.date).slice(0, 16) + '|' + e.type + '|' + e.amount;
}

if (typeof module !== 'undefined') module.exports = { parseLedgerSms: parseLedgerSms, guessLedgerCategory: guessLedgerCategory, ledgerDupKey: ledgerDupKey, LEDGER_CATEGORIES: LEDGER_CATEGORIES };
