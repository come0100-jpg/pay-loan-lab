/* Pay & Loan Lab — 연봉 실수령액 · 시급 · 대출이자 · 적금 복리 계산기 — app.js
 * 2026-12-19 기준. 모든 계산은 브라우저 안에서만 이루어집니다.
 */
(function () {
  'use strict';

  /* =====================================================================
   * 1. 2026 constants (verified 2026-12-19)
   * ===================================================================== */

  var RATE = {
    pensionRate: 0.0475,       // 국민연금 근로자 4.75% (전체 9.5%)
    pensionMin: 410000,        // 기준소득월액 하한 (2026.7~2027.6)
    pensionMax: 6590000,       // 기준소득월액 상한
    healthRate: 0.03595,       // 건강보험 근로자 3.595% (전체 7.19%의 50%)
    healthMin: 10080,          // 월 보험료 하한 (근로자분)
    healthCapBase: 127725731,  // 보수월액 상한 (2026)
    ltcRatio: 0.9448 / 7.19,   // 장기요양 = 건강보험료 × (0.9448 / 7.19) ≈ 13.14%
    employRate: 0.009          // 고용보험(실업급여) 근로자 0.9%
  };

  var MIN_WAGE = 10320;          // 2026년 법정 최저시급
  var MIN_WAGE_MONTH_HOURS = 209;
  var PROBATION_RATE = 0.9;      // 수습 3개월 10% 감액 (1년 이상 계약, 최저임금 90% 이상)

  var TAX_BRACKETS = [
    { upTo: 14000000, rate: 0.06, deduct: 0 },
    { upTo: 50000000, rate: 0.15, deduct: 1260000 },
    { upTo: 88000000, rate: 0.24, deduct: 5760000 },
    { upTo: 150000000, rate: 0.35, deduct: 15440000 },
    { upTo: 300000000, rate: 0.38, deduct: 19940000 },
    { upTo: 500000000, rate: 0.40, deduct: 25940000 },
    { upTo: 1000000000, rate: 0.42, deduct: 35940000 },
    { upTo: Infinity, rate: 0.45, deduct: 65940000 }
  ];

  var TAB_IDS = ['salary', 'hourly', 'loan', 'savings'];
  var DEFAULT_LANG = 'ko';
  var STORE_LANG = 'pll-lang';
  var STORE_THEME = 'pll-theme';

  var state = {
    lang: DEFAULT_LANG,
    theme: 'light',
    tab: 'salary',
    initialized: false,
    results: {},
    calcTimer: null,
    affiliate: null
  };

  /* =====================================================================
   * 2. Helpers
   * ===================================================================== */

  function $(id) { return document.getElementById(id); }
  function qs(sel) { return document.querySelector(sel); }
  function qsa(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function radioVal(name, fallback) {
    var el = qs('input[name="' + name + '"]:checked');
    return el ? el.value : fallback;
  }
  function num(id, fallback) {
    var el = $(id);
    if (!el) { return fallback; }
    var v = parseFloat(el.value);
    return isFinite(v) ? v : fallback;
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function floor10(n) { return Math.floor((n + 1e-4) / 10) * 10; }
  function round0(n) { return Math.round(n); }
  function fmtNum(n) {
    var v = Math.round(n);
    try { return v.toLocaleString('ko-KR'); } catch (e) { return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  }
  function fmtWon(n) {
    var s = fmtNum(n);
    return state.lang === 'en' ? ('₩' + s) : (s + '원');
  }
  function fmtUSD(krw) {
    var rate = Math.max(1, num('usd-rate', 1450));
    var usd = krw / rate;
    var fixed = usd >= 1000 ? Math.round(usd).toLocaleString('en-US') : usd.toFixed(usd < 100 ? 1 : 0);
    return '$' + fixed;
  }
  function pctStr(x, digits) {
    var d = digits === undefined ? 2 : digits;
    return (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toFixed(d) + '%';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function tpl(key, vars) {
    var s = t(key);
    if (vars) {
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          s = s.split('{' + k + '}').join(vars[k]);
        }
      }
    }
    return s;
  }
  function t(key) {
    var d = I18N[state.lang] || I18N.ko;
    if (d[key] !== undefined) { return d[key]; }
    if (I18N.ko[key] !== undefined) { return I18N.ko[key]; }
    return key;
  }

  /* =====================================================================
   * 3. I18N dictionary
   * ===================================================================== */

  var META_TEXT = {
    ko: {
      title: 'Pay & Loan Lab — 연봉 실수령액 · 시급 · 대출이자 · 적금 복리 계산기 (2026)',
      desc: '2026년 기준 4대보험 요율과 최저임금으로 연봉·월급 실수령액, 시급·주휴수당, 대출 상환 방식 3가지 비교(원리금균등·원금균등·만기일시), 적금·예금 복리 수익을 한 화면에서 계산합니다. 모든 계산은 브라우저 안에서 이루어지며 입력한 값은 전송되지 않습니다.'
    },
    en: {
      title: 'Pay & Loan Lab — Korea Take-Home Pay, Hourly Wage, Loan & Savings Calculators (2026)',
      desc: 'Korean 2026 calculators for take-home pay (four major insurances and simplified withholding tax), hourly wage with weekly holiday allowance, three loan repayment methods compared, and savings interest with tax. Everything runs in your browser; nothing you type is uploaded.'
    }
  };

  var I18N = {
    ko: {
      skipLink: '본문으로 건너뛰기',
      brand: 'Pay & Loan Lab',
      brandTag: '연봉·시급·대출·적금 계산기 · 2026 기준',
      themeDark: '다크',
      themeLight: '라이트',
      heroKicker: '2026년 기준 · 요율 확인일 2026-12-19',
      heroTitle: '월급 실수령액부터 대출 이자, 적금 만기까지 한 번에',
      heroSub: '2026년 4대보험 요율(국민연금 4.75% · 건강보험 7.19%의 50%)과 최저임금 10,320원을 반영해 연봉 실수령액, 시급·주휴수당, 대출 3가지 상환 방식, 적금·예금 만기 수령액을 계산합니다.',
      heroChip1: '연봉 실수령액',
      heroChip2: '시급·주휴수당',
      heroChip3: '대출 상환 비교',
      heroChip4: '적금·복리',
      heroNotice: '모의 계산 참고용입니다. 실제 공제·세액은 회사의 원천징수 비율, 국세청 근로소득 간이세액표, 연말정산, 금융기관 약정 조건에 따라 달라집니다.',
      tabSalary: '연봉·월급 실수령액',
      tabSalarySub: '2026 4대보험',
      tabHourly: '시급·주휴수당',
      tabHourlySub: '최저시급 10,320원',
      tabLoan: '대출이자·상환 비교',
      tabLoanSub: '3가지 상환 방식',
      tabSavings: '적금·예금·복리',
      tabSavingsSub: '단리·월복리·세후',
      resultBadge: '계산 결과',
      copyBtn: '결과 복사',
      printBtn: '인쇄하기',
      copiedMsg: '결과를 복사했어요.',
      copyFailedMsg: '복사에 실패했어요. 직접 선택해 복사해 주세요.',
      printMeta: 'Pay & Loan Lab 계산 요약 — 모의 계산 참고용',
      printInputs: '입력값',
      printResults: '계산 결과',
      printDisclaimer: '이 계산은 2026년 공개된 요율·법령을 바탕으로 한 모의 계산 참고용이며, 실제 금액은 회사·국세청·금융기관의 적용 기준에 따라 달라집니다. Pay & Loan Lab · Everyday Smart Living',
      summaryFooter: 'Pay & Loan Lab (모의 계산 참고용)',

      /* Salary */
      salaryTitle: '연봉·월급 실수령액 계산기',
      salaryLead: '연봉 또는 월급을 넣으면 2026년 근로자 부담 4대보험료와 근로소득세·지방소득세를 빼고 매달 통장에 들어오는 실수령액을 알려드립니다.',
      salaryInputTitle: '급여 정보 입력',
      salaryModeLabel: '입력 기준',
      salaryModeAnnual: '연봉',
      salaryModeMonthly: '월급',
      salaryAmountLabel: '연봉 (세전)',
      salaryAmountMonthlyLabel: '월급 (세전)',
      salaryAmountHint: '원 단위로 입력하세요. 예: 50,000,000',
      salaryAmountHintMonthly: '월 급여를 원 단위로 입력하세요. 예: 4,000,000',
      salaryNonTaxLabel: '비과세액 (월)',
      salaryDependentsLabel: '부양가족 수 (본인 포함)',
      salaryChildrenLabel: '8~20세 자녀 수',
      salarySeveranceLabel: '퇴직금',
      salarySeveranceSeparate: '별도',
      salarySeveranceIncluded: '포함',
      salaryFormSub: '비과세액(식대 등)은 과세 대상 급여에서 빠지고, 그 금액을 기준으로 4대보험료와 소득세를 계산합니다.',
      salaryResultTitle: '월 실수령액',
      salaryNetMonthlyLabel: '매달 통장에 들어오는 금액 (세후)',
      salaryGrossMonthly: '월 급여 (세전)',
      salaryTaxableMonthly: '과세 대상 월 급여',
      salaryInsTotal: '4대보험 합계',
      salaryTaxTotal: '소득세 + 지방소득세',
      salaryNote: '2026년 근로자 부담 요율(국민연금 4.75%, 건강보험 3.595%, 장기요양 건강보험료×13.14%, 고용보험 0.9%)과 2026년 근로소득 간이세액표 산식을 재현한 간이세액 근사치입니다. 실제 세액은 회사 원천징수 비율(80·100·120%)과 연말정산 결과에 따라 달라집니다. (표준세액공제 13만 원 등 연말정산 개인 공제는 별도)',
      salaryFact1: '국민연금은 기준소득월액 410,000~6,590,000원 범위로 상·하한이 적용되고, 월 보험료는 10원 미만 절사합니다.',
      salaryFact2: '건강보험료는 보수월액의 3.595%(총 7.19%의 절반), 장기요양보험료는 건강보험료 × (0.9448 ÷ 7.19)입니다. 건강보험료 하한은 10,080원입니다.',
      salaryFact3: '식대 등 월 200,000원까지의 비과세액은 과세 대상 급여에서 빠져 4대보험료와 소득세가 줄어듭니다.',
      salaryFact4: '퇴직금 “포함”을 고르면 연간 총액을 13으로 나눈 금액을 월 급여로 보고, 퇴직금 1개월분은 별도 적립으로 안내합니다.',
      salStatusMonthly: '월급 기준 · 연 환산 {annual}',
      salStatusAnnual: '연봉 {annual} 기준 (월 환산 {monthly})',
      salStatusSeveranceIncluded: '퇴직금 포함: 연간 총액 ÷ 13 = 월 급여 {monthly} · 퇴직금 1개월분 약 {sev} 별도 적립',
      salStatusSeveranceSeparate: '퇴직금 별도: 퇴직금은 연봉에 포함되지 않습니다(1년 이상 근속 시 1개월분 이상).',
      salTaxableSub: '비과세 {non}원 제외',
      salTaxableSubNone: '비과세 없음',
      bPension: '국민연금 (4.75%)',
      bHealth: '건강보험 (3.595%)',
      bLtc: '장기요양보험 (건보료×13.14%)',
      bEmploy: '고용보험 (0.9%)',
      bInsSubtotal: '4대보험료 합계',
      bIncomeTax: '근로소득세 (간이세액 근사)',
      bLocalTax: '지방소득세 (소득세×10%)',
      bTaxSubtotal: '세금 합계',
      bTotalDeduct: '공제 합계',
      bNetMonthly: '월 실수령액 (세후)',
      bNetAnnual: '연 실수령액 (급여 기준, 세후)',
      bPensionBase: '연금 기준소득월액',
      bInsGroup: '4대보험 (근로자 부담)',
      bTaxGroup: '세금 (근로소득세·지방소득세)',
      bDeductGroup: '공제 내역',
      salTaxBaseNote: '과세표준(연) {base} · 산출세액 {tax} · 근로소득세액공제 {credit} · 자녀세액공제 {child}',
      salUsdLine: '참고 환산 (₩{rate} = $1): 세전 {gross}/월 · 세후 {net}/월 · 연 세후 {annual}',
      salPresetTrack: '프리셋',

      /* Hourly */
      hourlyTitle: '시급 · 주휴수당 · 알바 급여 계산기',
      hourlyLead: '2026년 최저시급 10,320원(월 209시간 기준 2,156,880원)을 기본으로 시급·근무시간·세금 처리를 넣으면 주휴수당을 포함한 일급·주급·월급·연봉을 계산합니다.',
      hourlyInputTitle: '근무 조건 입력',
      hourlyWageLabel: '시급 (원)',
      hourlyWageHint: '2026년 법정 최저시급은 10,320원입니다.',
      hourlyHoursLabel: '1일 근무시간',
      hourlyDaysLabel: '주 근무일수',
      hourlyProbationLabel: '수습기간 3개월 10% 감액 적용 (1년 이상 계약, 최저임금의 90% 이상만 가능)',
      hourlyProbationLabelShort: '수습기간(3개월) 월급 · 감액 후',
      hourlyTaxLabel: '세금 적용',
      hourlyTaxNone: '없음 (세전)',
      hourlyTaxFreelance: '3.3% 프리랜서 (사업소득세 3% + 지방 0.3%)',
      hourlyTaxInsurance: '4대보험 9.72% 약식 (소득세 제외)',
      hourlyTaxHint: '4대보험 9.72%는 국민연금 4.75% + 건강보험 3.595% + 장기요양 0.4724% + 고용보험 0.9%를 합친 근로자 부담 약식 요율입니다.',
      hourlyResultTitle: '월 급여 (주휴수당 포함)',
      hourlyNetLabel: '월 세후 급여 (선택한 세금 적용 후)',
      hourlyDailyLabel: '일급 (시급 × 1일 시간)',
      hourlyWeeklyLabel: '주급 (주휴수당 포함)',
      hourlyMonthlyLabel: '월급 (세전)',
      hourlyAnnualLabel: '연봉 환산 (세전)',
      hourlyHolidayWeekLabel: '주휴수당 (주당)',
      hourlyHolidayMonthLabel: '주휴수당 (월 환산)',
      hourlyNote: '주휴수당은 4주 평균 1주 소정근로시간이 15시간 이상일 때 (주 소정근로시간 ÷ 40) × 8시간 × 시급(주 40시간 상한)으로 계산합니다. 실제 급여는 회사의 급여 체계, 가산수당, 원천징수에 따라 달라질 수 있습니다.',
      hourlyFact1: '2026년 법정 최저시급은 10,320원, 월 환산액은 2,156,880원(주 40시간·월 209시간 기준)입니다.',
      hourlyFact2: '1주 소정근로시간이 15시간 이상이고 소정근로일을 개근하면 주휴수당이 발생합니다.',
      hourlyFact3: '1년 이상 근로계약을 맺은 수습 근로자는 수습 시작 후 3개월 이내에 한해 최저임금의 90%(9,288원)까지 감액할 수 있습니다.',
      hourlyFact4: '2026년 4대보험 근로자 부담은 국민연금 4.75% + 건강보험 3.595% + 장기요양 0.4724% + 고용보험 0.9% ≈ 9.72%입니다.',
      hrStatus: '주 {wh}시간 근무 · 월 환산 유급 {mh}시간 · 주휴 {hh}시간',
      hrStatusProbation: '수습 3개월(시급의 90% = {pw}) 적용 · 3개월 후 {mw}',
      hrWarnBelowMin: '입력한 시급 {w}은 2026년 최저임금 {min}보다 낮습니다. 최저임금 미달입니다.',
      hrWarnBelowMinProbation: '수습 감액을 적용해도 시급 {w}은 수습 최저시급 {minp}(최저임금의 90%)보다 낮습니다.',
      hrOkMin: '2026년 최저임금 {min} 이상입니다.',
      hrOkProbation: '수습 3개월 한정으로 최저임금의 90%인 {minp} 이상이면 감액이 가능합니다. (수습 후에는 {min} 이상 필요)',
      hrHolidayYes: '주 15시간 이상 근무 → 주휴수당이 발생합니다. (주휴 {hh}시간)',
      hrHolidayNo: '주 15시간 미만 → 주휴수당이 없습니다.',
      hrHolidaySub: '주휴수당 = (주 소정근로시간 ÷ 40) × 8시간 × 시급, 주 40시간 상한',
      hrProbationZero: '수습 감액 미적용',
      hrProbationApplied: '수습 시급 {pw} · 3개월 후 시급 {w}',
      bHourlyDaily: '일급 (시급 × 1일 {h}시간)',
      bHourlyWeeklyHours: '주 소정근로시간 (1일 {h}시간 × 주 {d}일)',
      bHourlyHolidayHours: '주휴시간 (주 15시간 이상)',
      bHourlyPaidHours: '월 환산 유급시간',
      bHourlyHolidayWeek: '주휴수당 (주당)',
      bHourlyHolidayMonth: '주휴수당 (월 환산)',
      bHourlyMonthlyGross: '월 급여 합계 (세전, 주휴 포함)',
      bHourlyProbationMonthly: '수습기간(3개월) 월급 (90%)',
      bHourlyWeeklyGross: '주급 합계 (주휴 포함)',
      bHourlyAnnualGross: '연봉 환산 (세전)',
      bHourlyFirstYear: '첫해 연봉 (수습 3개월 포함, 세전)',
      bHourlyTax: '세금 공제 ({tax})',
      bHourlyTaxNone: '세금 없음',
      bHourlyNetMonthly: '월 세후 급여',
      bHourlyNetAnnual: '연 환산 세후 급여',
      taxModeNoneLabel: '없음',
      taxModeFreelanceLabel: '3.3% 프리랜서',
      taxModeInsuranceLabel: '4대보험 9.72% 약식',

      /* Loan */
      loanTitle: '대출이자 · 상환 방식 비교 계산기',
      loanLead: '대출 원금·연 금리·기간·거치기간을 넣으면 원리금균등, 원금균등, 만기일시상환 3가지 방식의 첫 달 납입액·월 평균 납입액·총 이자액·총 상환액을 한 표에서 나란히 비교합니다.',
      loanInputTitle: '대출 조건 입력',
      loanPrincipalLabel: '대출 원금 (원)',
      loanRateLabel: '연 금리 (%)',
      loanTermLabel: '대출 기간',
      loanUnitMonths: '개월',
      loanUnitYears: '년',
      loanGraceLabel: '거치기간 (개월)',
      loanGraceHint: '거치기간에는 원금을 갚지 않고 이자만 납부합니다. (예: 24개월 거치 후 36개월 분할)',
      loanFormSub: '원리금균등은 매달 같은 금액, 원금균등은 원금을 같게 나누고 이자가 점점 줄며, 만기일시는 만기일에 원금을 한 번에 갚습니다.',
      loanResultTitle: '3가지 상환 방식 비교',
      loanBestInterestLabel: '가장 이자가 적은 방식의 총 이자액',
      loanColMethod: '상환 방식',
      loanColFirst: '첫 달 납입액',
      loanColAvg: '월 평균 납입액',
      loanColInterest: '총 이자액',
      loanColTotal: '총 상환액',
      loanScheduleSummary: '회차별 상환 스케줄 보기',
      loanMethodEqual: '원리금균등',
      loanMethodPrincipal: '원금균등',
      loanMethodBullet: '만기일시상환',
      loanSchNo: '회차',
      loanSchPayment: '납입액',
      loanSchPrincipal: '원금',
      loanSchInterest: '이자',
      loanSchBalance: '잔여 원금',
      loanNote: '원 단위 미만은 반올림해 회차별 납입액을 계산했으며, 실제 금융기관의 이자 계산일수(365일·월 단위)와 중도상환수수료·인지세 등에 따라 달라질 수 있습니다.',
      loanFact1: '원리금균등은 매월 같은 금액을 내므로 초기에는 이자 비중이 크고, 월 납입액이 일정해 가계 계획을 세우기 쉽습니다.',
      loanFact2: '원금균등은 원금을 매달 똑같이 나눠 초기 납입액이 가장 크지만, 총 이자액은 원리금균등보다 적습니다.',
      loanFact3: '만기일시상환은 만기까지 이자만 내다가 마지막에 원금을 한 번에 갚는 방식으로 총 이자 부담이 가장 큽니다.',
      loanFact4: '거치기간이 있으면 그 기간에는 이자만 납부하고, 거치 종료 후 남은 기간에 원금을 나눠 갚습니다.',
      loanBestTag: '이자 최소',
      loanBestStatus: '{method} · 총 상환액 {total} · 총 이자 {interest}',
      loanSubGrace: '거치 {g}개월 이자만 납부',
      loanSubBullet: '만기에 원금 {p} 일시 상환',
      loanSubLast: '마지막 달 납입액 {last}',
      loanStatusLine: '총 {n}회 · 연 {rate}% · 거치 {g}개월 · 원금 {p}',
      loanScheduleFoot: '총 {n}회 · 납입 합계 {total} · 이자 합계 {interest} · 마지막 달 납입액 {last}',
      loanZeroNotice: '대출 원금을 입력하면 3가지 상환 방식을 비교합니다.',

      /* Savings */
      savingsTitle: '적금 · 예금 · 복리 수익 계산기',
      savingsLead: '매달 적립하는 적금과 목돈을 한 번에 넣는 예금의 단리·월복리 이자, 이자소득세, 만기 실수령액을 계산합니다.',
      savingsInputTitle: '저축 조건 입력',
      savingsModeLabel: '저축 방식',
      savingsModeMonthly: '적금 (매달 적립)',
      savingsModeLump: '예금 (목돈 예치)',
      savingsAmountMonthlyLabel: '월 적립액 (원)',
      savingsAmountLumpLabel: '예치금 (원)',
      savingsRateLabel: '연 이자율 (%)',
      savingsTermLabel: '기간 (개월)',
      savingsInterestLabel: '이자 계산 방식',
      savingsInterestSimple: '단리',
      savingsInterestCompound: '월복리',
      savingsTaxLabel: '과세 구분',
      savingsTaxGeneral: '일반과세 15.4% (이자소득세 14% + 지방소득세 1.4%)',
      savingsTaxPreferential: '세금우대 9.5%',
      savingsTaxExempt: '비과세 0% (세금우대저축·ISA 등)',
      savingsFormSub: '적금 단리는 매월 첫날 적립하고 첫 회차가 가장 오래 이자를 받는 방식(월적립식)으로, 월복리는 매달 이자가 원금에 더해집니다.',
      savingsResultTitle: '만기 실수령액',
      savingsMaturityLabel: '만기 때 받는 세후 금액 (원금 + 세후 이자)',
      savingsPrincipalLabel: '납입 원금 합계',
      savingsInterestGrossLabel: '세전 이자',
      savingsTaxLabelShort: '이자소득세',
      savingsInterestNetLabel: '세후 이자',
      savingsNote: '단리·월복리와 세율은 입력값 기준의 단순 계산이며, 실제 금융기관의 이자 계산 방식(일수 계산, 우대금리, 중도해지 이율)과 세금(종합과세, ISA 과세이연 등)에 따라 달라질 수 있습니다.',
      savingsFact1: '이자소득세는 이자소득세 14% + 지방소득세 1.4% = 15.4%가 일반과세입니다. (2025년부터 이자·배당소득 상위 구간은 종합과세될 수 있습니다.)',
      savingsFact2: '월복리는 매달 발생한 이자가 원금에 더해져 다음 달 이자에도 이자가 붙는 방식입니다.',
      savingsFact3: '적금 단리는 첫 회차 적립금이 가장 오래 이자를 받으므로 같은 금리라도 예치 방식에 따라 이자가 달라집니다.',
      savingsFact4: '비과세 종합저축·ISA 등 비과세·세금우대 상품은 가입 조건과 한도가 정해져 있으니 가입 전에 확인하세요.',
      svStatusMonthly: '적금 · 매달 {a} × {n}개월 · {it} · {tax}',
      svStatusLump: '예금 · {a} 예치 · {n}개월 · {it} · {tax}',
      svTaxSub: '세율 {r}',
      svYieldSub: '세후 연환산 수익률 {y}',
      bSvMethod: '저축 방식',
      bSvAmount: '적립·예치 금액',
      bSvRate: '연 이자율 · 계산 방식',
      bSvPrincipal: '납입 원금 합계',
      bSvInterestGross: '세전 이자',
      bSvTax: '이자소득세 ({r})',
      bSvInterestNet: '세후 이자',
      bSvMaturity: '만기 실수령액',
      bSvYield: '세후 연환산 수익률',
      svMonthlyDesc: '적금 (매달 {a}원 × {n}개월)',
      svLumpDesc: '예금 ({a}원 × {n}개월)',
      svRateDesc: '연 {r}% · {it}',

      /* FAQ */
      faqTitle: '자주 묻는 질문',
      faq1Q: '2026년 4대보험 근로자 부담률은 얼마인가요?',
      faq1A: '국민연금 4.75%(기준소득월액 410,000~6,590,000원 범위), 건강보험 3.595%(총 7.19%의 절반), 장기요양보험은 건강보험료의 13.14%(0.9448% ÷ 7.19%), 고용보험 0.9%입니다. 2026년부터 국민연금은 2025년 4.5%에서 4.75%로, 건강보험은 7.09%에서 7.19%로 인상됐습니다.',
      faq2Q: '연봉 5,000만 원이면 월 실수령액은 얼마인가요?',
      faq2A: '비과세 20만 원, 부양가족 1명(본인) 기준으로 계산하면 월 실수령액은 약 370만 원대 후반입니다. 부양가족이 늘수록 소득세가 줄고, 식대 등 비과세액이 커질수록 4대보험료와 소득세가 함께 줄어듭니다. 위 계산기에 조건을 넣어 정확한 금액을 확인하세요.',
      faq3Q: '2026년 최저임금과 주휴수당은 어떻게 계산하나요?',
      faq3A: '2026년 법정 최저시급은 10,320원이고 월 환산액은 2,156,880원(주 40시간·월 209시간 기준)입니다. 1주 소정근로시간이 15시간 이상이면 (주 소정근로시간 ÷ 40) × 8시간 × 시급(주 40시간 상한)으로 주휴수당이 발생합니다.',
      faq4Q: '대출 상환 방식 중 어떤 것이 이자가 가장 적나요?',
      faq4A: '같은 금리·기간이라면 원금을 빨리 갚는 원금균등의 총 이자가 가장 적고, 만기일시상환이 가장 많습니다. 다만 원금균등은 첫 달 납입액이 커서 매달 부담 가능한 금액을 함께 비교해야 합니다. 위 비교 표에서 세 가지 방식을 나란히 확인하세요.',
      faq5Q: '입력한 급여·대출 정보는 어디로 전송되나요?',
      faq5A: '모든 계산은 브라우저 안에서만 이루어지며 입력한 값은 서버로 전송·저장되지 않습니다. 익명 페이지 조회와 버튼 클릭 통계만 Google Analytics(G-DNGVSZ3SN9)로 수집됩니다.',
      faq6Q: '스마트폰 홈 화면에 설치해 오프라인으로 쓸 수 있나요?',
      faq6A: '네. 브라우저의 “홈 화면에 추가” 또는 “앱 설치”를 선택하면 PWA로 설치됩니다. 페이지와 계산기가 기기에 캐시되어 인터넷이 없어도 동작합니다.',

      /* Gear */
      gearNo: 'GEAR',
      gearTitle: '재테크·사무 데스크에 도움이 되는 용품',
      gearSub: '숫자 키패드·계산기, 데스크 매트, 가계부 바인더, 랩탑 스탠드, USB-C 허브 — 급여·가계부·대출 관리에 쓸 만한 데스크 용품을 알리익스프레스에서 골랐습니다.',
      gear1Cat: '숫자 키패드', gear1Name: 'JOMAA 블루투스·2.4G 무선 숫자 키패드 (디스플레이·계산기 기능)', gear1Desc: '숫자 입력과 간단한 계산이 함께 되는 34키 무선 숫자 키패드로, 급여·예산 정리에 편합니다.',
      gear2Cat: '데스크 매트', gear2Name: '대형 방수 PU 가죽 책상 보호 데스크 매트', gear2Desc: '키보드·마우스 아래 깔아 책상을 보호하고 계산기·가계부를 펼쳐 놓기 좋은 방수 데스크 매트입니다.',
      gear3Cat: '가계부 바인더', gear3Name: '지퍼형 봉투·예산 시트·스티커가 포함된 가계부 바인더 세트', gear3Desc: '현금 봉투와 예산 시트, 스티커, 펜 홀더가 함께 들어 있는 저축·가계부 정리 바인더입니다.',
      gear4Cat: '랩탑 스탠드', gear4Name: '알루미늄 접이식 높이 조절 노트북 스탠드', gear4Desc: '노트북을 눈높이에 맞춰 올려 주고 접어서 휴대할 수 있는 알루미늄 거치대입니다.',
      gear5Cat: 'USB-C 허브', gear5Name: 'Baseus 7-in-1 Gen 2 USB-C 허브 (4K 60Hz HDMI·PD 100W·SD/TF)', gear5Desc: 'HDMI 4K 60Hz 출력, USB-A 3개, PD 100W 충전, SD/TF 카드 리더를 하나로 모은 멀티포트입니다.',
      gearCta: '알리익스프레스에서 보기 ↗',
      disclosure: 'Disclosure: As an AliExpress Affiliate, we earn from qualifying purchases at no extra cost to you.',

      /* Footer */
      footerText1: 'Pay & Loan Lab — Everyday Smart Living이 만든 무료 계산기',
      footerShop: 'Digital downloads & templates',
      footerShopNote: 'Printable planners, 4K wallpapers and video loops made by the same studio.',
      browseStore: 'Browse the whole store',
      footerAlso: 'Also from Everyday Smart Living',
      footerNote: '계산은 모두 브라우저 안에서 이루어지며 입력한 값은 어디에도 전송되지 않습니다. 상점 링크는 Gumroad, 제품 링크는 AliExpress로 연결되며 입력한 값은 그들과 공유되지 않습니다. 익명 페이지 조회·상호작용 통계만 Google Analytics(G-DNGVSZ3SN9)로 수집됩니다. 이 사이트는 금융기관·정부 기관이 아니며 모의 계산 참고용입니다.',
      footerTagline: '내 월급과 이자, 한눈에 계산하세요.'
    },

    en: {
      skipLink: 'Skip to content',
      brand: 'Pay & Loan Lab',
      brandTag: 'Salary · Hourly · Loan · Savings · 2026 Korea',
      themeDark: 'Dark',
      themeLight: 'Light',
      heroKicker: '2026 Korea rules · Rates checked 2026-12-19',
      heroTitle: 'Take-home pay, loan interest and savings — all in one place',
      heroSub: "Built on Korea's 2026 four major insurance rates (National Pension 4.75%, 50% of the 7.19% health rate) and the 10,320 won minimum wage. Calculate monthly take-home pay, hourly pay with weekly holiday allowance, three loan repayment methods, and savings maturity after tax.",
      heroChip1: 'Take-home pay',
      heroChip2: 'Hourly & holiday pay',
      heroChip3: 'Loan comparison',
      heroChip4: 'Savings & compound',
      heroNotice: 'For reference only. Actual deductions and tax depend on your employer withholding rate, the NTS simplified withholding table, year-end settlement, and each lender’s terms.',
      tabSalary: 'Salary take-home',
      tabSalarySub: '2026 insurances',
      tabHourly: 'Hourly & holiday pay',
      tabHourlySub: 'Min wage 10,320',
      tabLoan: 'Loan interest compare',
      tabLoanSub: '3 repayment methods',
      tabSavings: 'Savings & compound',
      tabSavingsSub: 'Simple · monthly · after tax',
      resultBadge: 'Results',
      copyBtn: 'Copy result',
      printBtn: 'Print',
      copiedMsg: 'Result copied.',
      copyFailedMsg: 'Copy failed. Please select and copy manually.',
      printMeta: 'Pay & Loan Lab summary — for reference only',
      printInputs: 'Inputs',
      printResults: 'Results',
      printDisclaimer: 'This is a reference calculation based on 2026 published rates and rules; actual amounts depend on your employer, NTS and financial institution. Pay & Loan Lab · Everyday Smart Living',
      summaryFooter: 'Pay & Loan Lab (for reference only)',

      salaryTitle: 'Salary & monthly take-home pay calculator',
      salaryLead: 'Enter an annual or monthly salary to see what actually lands in your account after the 2026 employee contributions to the four major insurances, income tax and local income tax.',
      salaryInputTitle: 'Enter your salary',
      salaryModeLabel: 'Input basis',
      salaryModeAnnual: 'Annual',
      salaryModeMonthly: 'Monthly',
      salaryAmountLabel: 'Annual salary (gross)',
      salaryAmountMonthlyLabel: 'Monthly salary (gross)',
      salaryAmountHint: 'Enter in KRW. Example: 50,000,000',
      salaryAmountHintMonthly: 'Enter monthly pay in KRW. Example: 4,000,000',
      salaryNonTaxLabel: 'Non-taxable allowance (monthly)',
      salaryDependentsLabel: 'Dependents (including yourself)',
      salaryChildrenLabel: 'Children aged 8–20',
      salarySeveranceLabel: 'Severance',
      salarySeveranceSeparate: 'Separate',
      salarySeveranceIncluded: 'Included',
      salaryFormSub: 'Non-taxable pay (such as meal allowance) is excluded from taxable wages, and insurance and income tax are calculated on the rest.',
      salaryResultTitle: 'Monthly take-home pay',
      salaryNetMonthlyLabel: 'What lands in your account each month (after tax)',
      salaryGrossMonthly: 'Monthly pay (gross)',
      salaryTaxableMonthly: 'Taxable monthly pay',
      salaryInsTotal: 'Four insurances total',
      salaryTaxTotal: 'Income + local income tax',
      salaryNote: 'Approximation using the 2026 employee rates (National Pension 4.75%, health 3.595%, long-term care = health × 13.14%, employment 0.9%) and the formula behind the 2026 simplified withholding table. Actual withholding depends on your employer’s rate (80/100/120%) and year-end settlement. (Personal credits such as the 130,000 won standard credit are separate.)',
      salaryFact1: 'National Pension applies a floor of 410,000 and a cap of 6,590,000 won on standard monthly income; each monthly premium is truncated below 10 won.',
      salaryFact2: 'Health insurance is 3.595% of monthly remuneration (half of 7.19%) and long-term care is health premium × (0.9448 ÷ 7.19). The employee health premium has a 10,080 won minimum.',
      salaryFact3: 'Non-taxable pay up to 200,000 won a month (e.g. meal allowance) is excluded from taxable wages, reducing both insurance and income tax.',
      salaryFact4: 'Choosing “Included” for severance treats the annual package as 13 months, reporting one month as accumulated severance.',
      salStatusMonthly: 'Monthly basis · {annual} a year',
      salStatusAnnual: 'Annual {annual} (≈ {monthly} a month)',
      salStatusSeveranceIncluded: 'Severance included: annual ÷ 13 = {monthly} a month · about {sev} a month set aside as severance',
      salStatusSeveranceSeparate: 'Severance separate: severance is not included in this salary (at least one month per year of service).',
      salTaxableSub: 'Excluding {non} non-taxable',
      salTaxableSubNone: 'No non-taxable amount',
      bPension: 'National Pension (4.75%)',
      bHealth: 'Health insurance (3.595%)',
      bLtc: 'Long-term care (health × 13.14%)',
      bEmploy: 'Employment insurance (0.9%)',
      bInsSubtotal: 'Four insurances subtotal',
      bIncomeTax: 'Income tax (simplified estimate)',
      bLocalTax: 'Local income tax (10% of income tax)',
      bTaxSubtotal: 'Tax subtotal',
      bTotalDeduct: 'Total deductions',
      bNetMonthly: 'Monthly take-home pay (after tax)',
      bNetAnnual: 'Annual take-home pay (salary, after tax)',
      bPensionBase: 'Pension standard monthly income',
      bInsGroup: 'Four insurances (employee share)',
      bTaxGroup: 'Tax (income tax · local income tax)',
      bDeductGroup: 'Deduction breakdown',
      salTaxBaseNote: 'Annual tax base {base} · computed tax {tax} · earned income credit {credit} · child credit {child}',
      salUsdLine: 'USD reference (₩{rate} = $1): gross {gross}/mo · net {net}/mo · annual net {annual}',

      hourlyTitle: 'Hourly wage · weekly holiday allowance · part-time pay calculator',
      hourlyLead: 'Based on the 2026 minimum wage of 10,320 won (2,156,880 won a month at 209 hours), enter your hourly rate, hours and tax type to see daily, weekly, monthly and annual pay including the weekly holiday allowance.',
      hourlyInputTitle: 'Enter your work conditions',
      hourlyWageLabel: 'Hourly wage (KRW)',
      hourlyWageHint: 'The 2026 statutory minimum wage is 10,320 won.',
      hourlyHoursLabel: 'Hours per day',
      hourlyDaysLabel: 'Days per week',
      hourlyProbationLabel: 'Apply the 3-month probation 10% reduction (contract of 1 year or more, not below 90% of minimum wage)',
      hourlyProbationLabelShort: 'Probation (3 months) monthly pay · after reduction',
      hourlyTaxLabel: 'Tax treatment',
      hourlyTaxNone: 'None (gross)',
      hourlyTaxFreelance: '3.3% freelancer (3% business income tax + 0.3% local)',
      hourlyTaxInsurance: 'Four insurances 9.72% simplified (excluding income tax)',
      hourlyTaxHint: 'The simplified 9.72% combines National Pension 4.75% + health 3.595% + long-term care 0.4724% + employment 0.9% (employee share).',
      hourlyResultTitle: 'Monthly pay (incl. holiday allowance)',
      hourlyNetLabel: 'Monthly pay after tax (selected treatment)',
      hourlyDailyLabel: 'Daily pay (hourly × hours)',
      hourlyWeeklyLabel: 'Weekly pay (incl. holiday allowance)',
      hourlyMonthlyLabel: 'Monthly pay (gross)',
      hourlyAnnualLabel: 'Annualised (gross)',
      hourlyHolidayWeekLabel: 'Weekly holiday allowance (per week)',
      hourlyHolidayMonthLabel: 'Weekly holiday allowance (monthly)',
      hourlyNote: 'The weekly holiday allowance applies when average weekly hours are 15 or more: (weekly hours ÷ 40) × 8 hours × hourly wage (capped at 40 hours). Real pay depends on company rules, overtime premiums and withholding.',
      hourlyFact1: 'The 2026 statutory minimum wage is 10,320 won an hour, or 2,156,880 won a month (40 hours a week, 209 hours).',
      hourlyFact2: 'If weekly contracted hours are 15 or more and you work all contracted days, the weekly holiday allowance is due.',
      hourlyFact3: 'For a probationary worker on a contract of one year or more, the minimum wage may be reduced by 10% (to 9,288 won) for the first 3 months.',
      hourlyFact4: '2026 employee contributions are National Pension 4.75% + health 3.595% + long-term care 0.4724% + employment 0.9% ≈ 9.72%.',
      hrStatus: '{wh} h/week · {mh} paid hours/month · holiday {hh} h',
      hrStatusProbation: 'Probation 3 months (90% = {pw}) applied · after 3 months {mw}',
      hrWarnBelowMin: 'The hourly wage {w} is below the 2026 minimum wage of {min}.',
      hrWarnBelowMinProbation: 'Even with the probation reduction, {w} is below the probation minimum of {minp} (90% of minimum wage).',
      hrOkMin: 'At or above the 2026 minimum wage of {min}.',
      hrOkProbation: 'The probation reduction is allowed for 3 months if pay is at least {minp} (90% of minimum wage). After probation, {min} is required.',
      hrHolidayYes: '15+ hours a week → weekly holiday allowance applies ({hh} h).',
      hrHolidayNo: 'Under 15 hours a week → no weekly holiday allowance.',
      hrHolidaySub: 'Holiday allowance = (weekly hours ÷ 40) × 8 h × hourly wage, capped at 40 h',
      hrProbationZero: 'Probation reduction not applied',
      hrProbationApplied: 'Probation wage {pw} · after 3 months {w}',
      bHourlyDaily: 'Daily pay (hourly × {h} h)',
      bHourlyWeeklyHours: 'Weekly contracted hours ({h} h × {d} days)',
      bHourlyHolidayHours: 'Weekly holiday hours (15+ h a week)',
      bHourlyPaidHours: 'Paid hours per month',
      bHourlyHolidayWeek: 'Weekly holiday allowance (per week)',
      bHourlyHolidayMonth: 'Weekly holiday allowance (monthly)',
      bHourlyMonthlyGross: 'Total monthly pay (gross, incl. holiday)',
      bHourlyProbationMonthly: 'Probation (3 months) monthly pay (90%)',
      bHourlyWeeklyGross: 'Total weekly pay (incl. holiday)',
      bHourlyAnnualGross: 'Annualised (gross)',
      bHourlyFirstYear: 'First-year total (3 months probation, gross)',
      bHourlyTax: 'Tax withheld ({tax})',
      bHourlyTaxNone: 'No tax',
      bHourlyNetMonthly: 'Monthly pay after tax',
      bHourlyNetAnnual: 'Annual after tax',
      taxModeNoneLabel: 'None',
      taxModeFreelanceLabel: '3.3% freelancer',
      taxModeInsuranceLabel: '4 insurances 9.72%',

      loanTitle: 'Loan interest · repayment method comparison',
      loanLead: 'Enter the principal, annual rate, term and grace period to compare equal payment, equal principal and bullet repayment side by side: first payment, average monthly payment, total interest and total repayment.',
      loanInputTitle: 'Enter loan terms',
      loanPrincipalLabel: 'Loan principal (KRW)',
      loanRateLabel: 'Annual interest rate (%)',
      loanTermLabel: 'Loan term',
      loanUnitMonths: 'months',
      loanUnitYears: 'years',
      loanGraceLabel: 'Grace period (months)',
      loanGraceHint: 'During the grace period only interest is paid, with no principal repayment. (e.g. 24 months grace, then 36 months)',
      loanFormSub: 'Equal payment: the same amount each month. Equal principal: the same principal each month with interest shrinking. Bullet: interest only until maturity, then the whole principal.',
      loanResultTitle: 'Compare three repayment methods',
      loanBestInterestLabel: 'Total interest of the cheapest method',
      loanColMethod: 'Method',
      loanColFirst: 'First payment',
      loanColAvg: 'Average monthly',
      loanColInterest: 'Total interest',
      loanColTotal: 'Total repayment',
      loanScheduleSummary: 'Show month-by-month schedule',
      loanMethodEqual: 'Equal payment',
      loanMethodPrincipal: 'Equal principal',
      loanMethodBullet: 'Bullet (at maturity)',
      loanSchNo: 'No.',
      loanSchPayment: 'Payment',
      loanSchPrincipal: 'Principal',
      loanSchInterest: 'Interest',
      loanSchBalance: 'Balance',
      loanNote: 'Each payment is rounded to the nearest won. Actual lenders may use different day-count conventions and may add prepayment fees or stamp tax.',
      loanFact1: 'Equal payment keeps the monthly amount constant; early payments are mostly interest, and it is easy to budget.',
      loanFact2: 'Equal principal pays the same principal every month. The first payment is the largest, but total interest is lower than equal payment.',
      loanFact3: 'Bullet repayment pays only interest until maturity, then the whole principal, so total interest is the highest.',
      loanFact4: 'With a grace period, only interest is paid during it, and the principal is repaid over the remaining months.',
      loanBestTag: 'Lowest interest',
      loanBestStatus: '{method} · total repayment {total} · total interest {interest}',
      loanSubGrace: '{g} months grace: interest only',
      loanSubBullet: 'Principal {p} due at maturity',
      loanSubLast: 'Last payment {last}',
      loanStatusLine: '{n} payments · {rate}% a year · grace {g} months · principal {p}',
      loanScheduleFoot: '{n} payments · total paid {total} · total interest {interest} · last payment {last}',
      loanZeroNotice: 'Enter a loan principal to compare the three repayment methods.',

      savingsTitle: 'Savings · deposit · compound interest calculator',
      savingsLead: 'Calculate simple or monthly-compound interest, interest income tax and maturity proceeds for an instalment savings plan or a lump-sum deposit.',
      savingsInputTitle: 'Enter savings terms',
      savingsModeLabel: 'Savings type',
      savingsModeMonthly: 'Instalment (monthly)',
      savingsModeLump: 'Deposit (lump sum)',
      savingsAmountMonthlyLabel: 'Monthly deposit (KRW)',
      savingsAmountLumpLabel: 'Lump sum (KRW)',
      savingsRateLabel: 'Annual interest rate (%)',
      savingsTermLabel: 'Term (months)',
      savingsInterestLabel: 'Interest method',
      savingsInterestSimple: 'Simple',
      savingsInterestCompound: 'Monthly compound',
      savingsTaxLabel: 'Tax treatment',
      savingsTaxGeneral: 'Standard 15.4% (14% income tax + 1.4% local)',
      savingsTaxPreferential: 'Tax-preferred 9.5%',
      savingsTaxExempt: 'Tax-exempt 0% (tax-preferred savings, ISA, etc.)',
      savingsFormSub: 'For instalment savings with simple interest, each deposit is made at the start of the month so the first deposit earns the most; monthly compound adds each month’s interest to the balance.',
      savingsResultTitle: 'Maturity proceeds',
      savingsMaturityLabel: 'Amount received at maturity after tax (principal + net interest)',
      savingsPrincipalLabel: 'Total principal paid',
      savingsInterestGrossLabel: 'Gross interest',
      savingsTaxLabelShort: 'Interest income tax',
      savingsInterestNetLabel: 'Net interest',
      savingsNote: 'Simple/compound interest and tax are calculated simply from your input. Actual banks may use day-count rules, bonus rates, early-withdrawal rates and different tax treatments (aggregate taxation, ISA deferral).',
      savingsFact1: 'Standard interest income tax is 14% income tax + 1.4% local tax = 15.4%. Since 2025, higher interest and dividend income may be aggregated for taxation.',
      savingsFact2: 'Monthly compounding adds each month’s interest to the principal, so the next month earns interest on it too.',
      savingsFact3: 'In simple-interest instalment savings, the first deposit earns interest for the longest time, so the timing of deposits changes the total.',
      savingsFact4: 'Tax-exempt products (tax-exempt savings, ISA) have eligibility rules and contribution limits — check before opening.',
      svStatusMonthly: 'Instalment · {a} × {n} months · {it} · {tax}',
      svStatusLump: 'Deposit · {a} · {n} months · {it} · {tax}',
      svTaxSub: 'rate {r}',
      svYieldSub: 'after-tax annualised {y}',
      bSvMethod: 'Savings type',
      bSvAmount: 'Deposit amount',
      bSvRate: 'Rate · method',
      bSvPrincipal: 'Total principal',
      bSvInterestGross: 'Gross interest',
      bSvTax: 'Interest income tax ({r})',
      bSvInterestNet: 'Net interest',
      bSvMaturity: 'Maturity proceeds',
      bSvYield: 'After-tax annualised yield',
      svMonthlyDesc: 'Instalment ({a} a month × {n} months)',
      svLumpDesc: 'Deposit ({a} × {n} months)',
      svRateDesc: '{r}% a year · {it}',

      faqTitle: 'Frequently asked questions',
      faq1Q: 'What are the 2026 employee contribution rates for the four major insurances?',
      faq1A: 'National Pension 4.75% (standard monthly income 410,000–6,590,000 won), health insurance 3.595% (half of 7.19%), long-term care 13.14% of the health premium (0.9448% ÷ 7.19%), and employment insurance 0.9%. From 2026, National Pension rose from 4.5% to 4.75% and health insurance from 7.09% to 7.19%.',
      faq2Q: 'What is the monthly take-home pay on a 50 million won salary?',
      faq2A: 'With a 200,000 won non-taxable meal allowance and one dependent (yourself), monthly take-home pay is in the late 3.7 million won range. More dependents reduce income tax, and more non-taxable pay reduces both insurance and income tax. Enter your details above for your own figure.',
      faq3Q: 'How are the 2026 minimum wage and weekly holiday allowance calculated?',
      faq3A: 'The 2026 statutory minimum wage is 10,320 won an hour, 2,156,880 won a month (40 hours a week, 209 hours). With 15 or more contracted hours a week, the weekly holiday allowance is (weekly hours ÷ 40) × 8 hours × hourly wage (capped at 40 hours).',
      faq4Q: 'Which loan repayment method costs the least interest?',
      faq4A: 'At the same rate and term, equal principal costs the least total interest and bullet repayment the most. However, equal principal has the largest first payment, so compare it with how much you can afford each month.',
      faq5Q: 'Where is the salary or loan data I enter sent?',
      faq5A: 'All calculations run in your browser; nothing you enter is sent or stored on a server. Only anonymous page views and button clicks are collected with Google Analytics (G-DNGVSZ3SN9).',
      faq6Q: 'Can I install it on my phone and use it offline?',
      faq6A: 'Yes. Choose “Add to Home screen” or “Install app” in your browser and it installs as a PWA. The page and calculators are cached on your device and work without internet.',

      gearNo: 'GEAR',
      gearTitle: 'Desk gear for personal finance and office work',
      gearSub: 'A numeric keypad-calculator, desk mat, budget binder, laptop stand and USB-C hub — desk items picked on AliExpress for managing pay, budgets and loans.',
      gear1Cat: 'Numeric keypad', gear1Name: 'JOMAA Bluetooth & 2.4G wireless numeric keypad with display and calculator', gear1Desc: 'A 34-key wireless keypad that also does quick sums — handy for pay and budget checks.',
      gear2Cat: 'Desk mat', gear2Name: 'Large waterproof PU leather desk protector mat', gear2Desc: 'A waterproof mat under your keyboard and mouse that protects the desk and leaves room for a calculator or ledger.',
      gear3Cat: 'Budget binder', gear3Name: 'Budget binder set with zipper envelopes, budget sheets and stickers', gear3Desc: 'A savings and budget binder with cash envelopes, budget sheets, stickers and a pen holder.',
      gear4Cat: 'Laptop stand', gear4Name: 'Aluminium foldable height-adjustable laptop stand', gear4Desc: 'Raises your laptop to eye level and folds flat to carry.',
      gear5Cat: 'USB-C hub', gear5Name: 'Baseus 7-in-1 Gen 2 USB-C hub (4K 60Hz HDMI · PD 100W · SD/TF)', gear5Desc: 'HDMI 4K 60Hz, three USB-A ports, 100W PD charging and SD/TF readers in one multiport hub.',
      gearCta: 'View on AliExpress ↗',
      disclosure: 'Disclosure: As an AliExpress Affiliate, we earn from qualifying purchases at no extra cost to you.',

      footerText1: 'Pay & Loan Lab — a free calculator by Everyday Smart Living',
      footerShop: 'Digital downloads & templates',
      footerShopNote: 'Printable planners, 4K wallpapers and video loops made by the same studio.',
      browseStore: 'Browse the whole store',
      footerAlso: 'Also from Everyday Smart Living',
      footerNote: 'Every calculation runs in your browser and nothing you type is sent anywhere. Store links go to Gumroad and product links to AliExpress, which do not receive your inputs. Only anonymous page-view and interaction statistics are collected with Google Analytics (G-DNGVSZ3SN9). This site is not a financial institution or government agency and is for reference only.',
      footerTagline: 'Your pay and interest, calculated at a glance.'
    }
  };

  /* =====================================================================
   * 4. Calculations — Salary
   * ===================================================================== */

  function earnedIncomeDeduction(grossAnnual) {
    // 소득세법 제47조 (2026년 귀속)
    var g = Math.max(0, grossAnnual);
    var d;
    if (g <= 5000000) { d = g * 0.70; }
    else if (g <= 15000000) { d = 3500000 + (g - 5000000) * 0.40; }
    else if (g <= 45000000) { d = 7500000 + (g - 15000000) * 0.15; }
    else if (g <= 100000000) { d = 12000000 + (g - 45000000) * 0.05; }
    else { d = 14750000 + (g - 100000000) * 0.02; }
    return Math.min(d, 20000000, g);
  }

  function deemedSpecialDeduction(grossAnnual, dependents) {
    // 2026년 근로소득 간이세액표 별표2 비고1: "특별소득공제 및 특별세액공제 중 일부" 산식
    var g = grossAnnual;
    var d = 0;
    if (dependents <= 1) {
      if (g <= 30000000) { d = 3100000 + g * 0.04; }
      else if (g <= 45000000) { d = 3100000 + g * 0.04 - (g - 30000000) * 0.05; }
      else if (g <= 70000000) { d = 3100000 + g * 0.015; }
      else { d = 3100000 + g * 0.005; }
    } else if (dependents === 2) {
      if (g <= 30000000) { d = 3600000 + g * 0.04; }
      else if (g <= 45000000) { d = 3600000 + g * 0.04 - (g - 30000000) * 0.05; }
      else if (g <= 70000000) { d = 3600000 + g * 0.02; }
      else { d = 3600000 + g * 0.01; }
    } else {
      if (g <= 30000000) { d = 5000000 + g * 0.07; }
      else if (g <= 45000000) { d = 5000000 + g * 0.07 - (g - 30000000) * 0.05; }
      else if (g <= 70000000) { d = 5000000 + g * 0.05; }
      else { d = 5000000 + g * 0.03; }
      if (g > 40000000) { d += (g - 40000000) * 0.04; }
    }
    return Math.max(0, d);
  }

  function basicIncomeTax(taxBase) {
    for (var i = 0; i < TAX_BRACKETS.length; i++) {
      if (taxBase <= TAX_BRACKETS[i].upTo) {
        return Math.max(0, taxBase * TAX_BRACKETS[i].rate - TAX_BRACKETS[i].deduct);
      }
    }
    return 0;
  }

  function earnedTaxCreditCap(grossAnnual) {
    // 소득세법 제59조② (2026)
    if (grossAnnual <= 33000000) { return 740000; }
    if (grossAnnual <= 70000000) { return Math.max(740000 - (grossAnnual - 33000000) * 0.008, 660000); }
    if (grossAnnual <= 120000000) { return Math.max(660000 - (grossAnnual - 70000000) * 0.5, 500000); }
    return Math.max(500000 - (grossAnnual - 120000000) * 0.5, 200000);
  }

  function childTaxCreditAnnual(children) {
    // 2026년 자녀세액공제: 1명 25만 / 2명 55만 / 3명 이상 55만 + 1명당 40만
    if (children <= 0) { return 0; }
    if (children === 1) { return 250000; }
    if (children === 2) { return 550000; }
    return 550000 + (children - 2) * 400000;
  }

  function calcSalary() {
    var mode = radioVal('salary-mode', 'annual');
    var sev = radioVal('severance', 'separate');
    var raw = Math.max(0, num('salary-amount', mode === 'annual' ? 50000000 : 4000000));
    var nonTax = Math.max(0, num('salary-nontax', 200000));
    var dependents = clamp(Math.round(num('salary-dependents', 1)), 1, 11);
    var children = clamp(Math.round(num('salary-children', 0)), 0, 10);

    var annualTotal = mode === 'annual' ? raw : raw * 12;
    var monthlyGross, severanceMonthly = 0;
    if (sev === 'included') {
      monthlyGross = annualTotal / 13;
      severanceMonthly = annualTotal / 13;
    } else {
      monthlyGross = annualTotal / 12;
    }
    monthlyGross = Math.round(monthlyGross);
    severanceMonthly = Math.round(severanceMonthly);

    var monthlyTaxable = Math.max(0, monthlyGross - nonTax);

    var pension = 0, health = 0, ltc = 0, employ = 0, pensionBase = 0;
    if (monthlyTaxable > 0) {
      pensionBase = clamp(monthlyTaxable, RATE.pensionMin, RATE.pensionMax);
      pension = floor10(pensionBase * RATE.pensionRate);
      var healthBase = Math.min(monthlyTaxable, RATE.healthCapBase);
      health = Math.max(floor10(healthBase * RATE.healthRate), RATE.healthMin);
      ltc = floor10(health * RATE.ltcRatio);
      employ = floor10(monthlyTaxable * RATE.employRate);
    }
    var insTotal = pension + health + ltc + employ;

    var annualTaxableSalary = monthlyTaxable * 12;
    var earnedDed = earnedIncomeDeduction(annualTaxableSalary);
    var earnedIncome = Math.max(0, annualTaxableSalary - earnedDed);
    var basicDed = 1500000 * dependents;
    var pensionDed = pension * 12;
    var specialDed = deemedSpecialDeduction(annualTaxableSalary, dependents);
    var taxBase = Math.max(0, earnedIncome - basicDed - pensionDed - specialDed);
    var computedTax = basicIncomeTax(taxBase);
    var creditRaw = computedTax <= 13000000 ? computedTax * 0.55 : 7150000 + (computedTax - 13000000) * 0.30;
    var earnedCredit = Math.min(creditRaw, earnedTaxCreditCap(annualTaxableSalary));
    var childCredit = childTaxCreditAnnual(children);
    var annualIncomeTax = Math.max(0, computedTax - earnedCredit - childCredit);
    var incomeTax = floor10(annualIncomeTax / 12);
    var localTax = floor10(incomeTax * 0.10);
    var taxTotal = incomeTax + localTax;
    var totalDeduct = insTotal + taxTotal;
    var netMonthly = Math.max(0, monthlyGross - totalDeduct);

    // Headings / labels that depend on mode
    var amountLabel = $('salary-amount-label');
    if (amountLabel) { amountLabel.textContent = mode === 'annual' ? t('salaryAmountLabel') : t('salaryAmountMonthlyLabel'); }
    var amountHint = $('salary-amount-hint');
    if (amountHint) { amountHint.textContent = mode === 'annual' ? t('salaryAmountHint') : t('salaryAmountHintMonthly'); }
    var amountInput = $('salary-amount');
    if (amountInput) {
      amountInput.setAttribute('step', mode === 'annual' ? '100000' : '10000');
    }

    $('salary-net-monthly').textContent = fmtWon(netMonthly);
    var statusParts = [];
    if (mode === 'annual') {
      statusParts.push(tpl('salStatusAnnual', { annual: fmtWon(raw), monthly: fmtWon(monthlyGross) }));
    } else {
      statusParts.push(tpl('salStatusMonthly', { annual: fmtWon(monthlyGross * 12) }));
    }
    if (sev === 'included') {
      statusParts.push(tpl('salStatusSeveranceIncluded', { monthly: fmtWon(monthlyGross), sev: fmtWon(severanceMonthly) }));
    } else {
      statusParts.push(t('salStatusSeveranceSeparate'));
    }
    $('salary-status').textContent = statusParts.join(' · ');

    $('salary-gross-monthly').textContent = fmtWon(monthlyGross);
    $('salary-taxable-monthly').textContent = fmtWon(monthlyTaxable);
    $('salary-taxable-sub').textContent = monthlyTaxable > 0
      ? tpl('salTaxableSub', { non: fmtNum(nonTax) })
      : t('salTaxableSubNone');
    $('salary-ins-total').textContent = fmtWon(insTotal);
    $('salary-tax-total').textContent = fmtWon(taxTotal);

    var rows = [];
    rows.push(row(t('bInsGroup'), '', { group: true }));
    rows.push(row(t('bPension'), fmtWon(pension), { negative: true }));
    rows.push(row(t('bHealth'), fmtWon(health), { negative: true }));
    rows.push(row(t('bLtc'), fmtWon(ltc), { negative: true }));
    rows.push(row(t('bEmploy'), fmtWon(employ), { negative: true }));
    rows.push(row(t('bInsSubtotal'), fmtWon(insTotal), { total: true }));
    rows.push(row(t('bTaxGroup'), '', { group: true }));
    rows.push(row(t('bIncomeTax'), fmtWon(incomeTax), { negative: true }));
    rows.push(row(t('bLocalTax'), fmtWon(localTax), { negative: true }));
    rows.push(row(t('bTaxSubtotal'), fmtWon(taxTotal), { total: true }));
    rows.push(row(t('bDeductGroup'), '', { group: true }));
    rows.push(row(t('bTotalDeduct'), fmtWon(totalDeduct), { total: true }));
    rows.push(row(t('bNetMonthly'), fmtWon(netMonthly), { total: true }));
    rows.push(row(t('bNetAnnual'), fmtWon(netMonthly * 12)));
    $('salary-breakdown').innerHTML = breakdownHTML(t('bDeductGroup'), rows) +
      '<p class="small-note">' + esc(tpl('salTaxBaseNote', {
        base: fmtWon(taxBase), tax: fmtWon(computedTax), credit: fmtWon(earnedCredit), child: fmtWon(childCredit)
      })) + '</p>';

    if (state.lang === 'en') {
      var rate = Math.max(1, num('usd-rate', 1450));
      $('salary-usd').innerHTML = esc(tpl('salUsdLine', {
        rate: fmtNum(rate), gross: fmtUSD(monthlyGross), net: fmtUSD(netMonthly), annual: fmtUSD(netMonthly * 12)
      }));
    } else {
      var usdEl = $('salary-usd');
      if (usdEl) { usdEl.innerHTML = ''; }
    }

    var inputs = [
      { label: t('salaryModeLabel'), value: mode === 'annual' ? t('salaryModeAnnual') : t('salaryModeMonthly') },
      { label: mode === 'annual' ? t('salaryAmountLabel') : t('salaryAmountMonthlyLabel'), value: fmtWon(raw) },
      { label: t('salaryNonTaxLabel'), value: fmtWon(nonTax) },
      { label: t('salaryDependentsLabel'), value: String(dependents) },
      { label: t('salaryChildrenLabel'), value: String(children) },
      { label: t('salarySeveranceLabel'), value: sev === 'included' ? t('salarySeveranceIncluded') : t('salarySeveranceSeparate') }
    ];
    var outRows = [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].group) { continue; }
      outRows.push({ label: rows[i].label, value: rows[i].value });
    }
    outRows.push({ label: t('salaryTaxableMonthly'), value: fmtWon(monthlyTaxable) });
    state.results.salary = {
      titleKey: 'salaryTitle',
      inputs: inputs,
      rows: outRows,
      amount: netMonthly,
      event: { tab: 'salary', monthly_net: Math.round(netMonthly), annual_salary: Math.round(annualTotal) }
    };
    return outRows;
  }

  /* =====================================================================
   * 5. Calculations — Hourly
   * ===================================================================== */

  function calcHourly() {
    var wage = Math.max(0, num('hourly-wage', MIN_WAGE));
    var hoursDay = clamp(num('hourly-hours', 8), 0, 24);
    var daysWeek = clamp(num('hourly-days', 5), 0, 7);
    var probationEl = $('hourly-probation');
    var probation = !!(probationEl && probationEl.checked);
    var taxEl = $('hourly-tax');
    var taxMode = taxEl ? taxEl.value : 'none';

    var weeklyHours = hoursDay * daysWeek;
    var holidayHours = weeklyHours >= 15 ? Math.min(weeklyHours, 40) / 40 * 8 : 0;
    var holidayWeek = Math.round(holidayHours * wage);
    var monthFactor = 365 / 84; // 365 / 12 / 7
    var monthlyPaidHours = Math.round((weeklyHours + holidayHours) * monthFactor);
    var monthlyHoliday = Math.round(holidayHours * monthFactor * wage);
    var monthlyGross = Math.round(monthlyPaidHours * wage);
    var dailyWage = Math.round(hoursDay * wage);
    var weeklyWage = Math.round(weeklyHours * wage + holidayWeek);
    var annualGross = monthlyGross * 12;

    var monthlyProbation = Math.round(monthlyGross * PROBATION_RATE);
    var probationWage = Math.round(wage * PROBATION_RATE);

    var baseMonthly = probation ? monthlyProbation : monthlyGross;
    var taxLabel = t('taxModeNoneLabel');
    var taxAmount = 0;
    if (taxMode === 'freelance') {
      taxAmount = floor10(baseMonthly * 0.033);
      taxLabel = t('taxModeFreelanceLabel');
    } else if (taxMode === 'insurance') {
      taxAmount = floor10(baseMonthly * 0.0972);
      taxLabel = t('taxModeInsuranceLabel');
    }
    var netMonthly = Math.max(0, baseMonthly - taxAmount);

    $('hourly-net-monthly').textContent = fmtWon(netMonthly);

    // Min wage alert
    var minAllowed = Math.round(MIN_WAGE * PROBATION_RATE); // 9,288
    var alertEl = $('hourly-minwage-alert');
    var alertHtml = '';
    if (probation && wage < MIN_WAGE) {
      if (wage < minAllowed) {
        alertHtml = '<p class="warn-banner">' + esc(tpl('hrWarnBelowMinProbation', { w: fmtWon(wage), minp: fmtWon(minAllowed) })) + '</p>';
      } else {
        alertHtml = '<p class="ok-banner">' + esc(tpl('hrOkProbation', { minp: fmtWon(minAllowed), min: fmtWon(MIN_WAGE) })) + '</p>';
      }
    } else if (wage < MIN_WAGE) {
      alertHtml = '<p class="warn-banner">' + esc(tpl('hrWarnBelowMin', { w: fmtWon(wage), min: fmtWon(MIN_WAGE) })) + '</p>';
    } else {
      alertHtml = '<p class="ok-banner">' + esc(tpl('hrOkMin', { min: fmtWon(MIN_WAGE) })) + '</p>';
    }
    if (alertEl) { alertEl.innerHTML = alertHtml; }

    var status = tpl('hrStatus', { wh: (Math.round(weeklyHours * 10) / 10), mh: monthlyPaidHours, hh: (Math.round(holidayHours * 100) / 100) });
    if (probation) {
      status += ' · ' + tpl('hrStatusProbation', { pw: fmtWon(probationWage), mw: fmtWon(wage) });
    }
    $('hourly-status').textContent = status;

    $('hourly-daily').textContent = fmtWon(dailyWage);
    $('hourly-weekly').textContent = fmtWon(weeklyWage);
    $('hourly-monthly').textContent = fmtWon(monthlyGross);
    $('hourly-annual').textContent = fmtWon(annualGross);
    $('hourly-holiday-week').textContent = fmtWon(holidayWeek);
    $('hourly-holiday-month').textContent = fmtWon(monthlyHoliday);
    $('hourly-probation-monthly').textContent = probation ? fmtWon(monthlyProbation) : fmtWon(monthlyGross) + ' (' + t('hrProbationZero') + ')';
    $('hourly-holiday-sub').textContent = (weeklyHours >= 15 ? tpl('hrHolidayYes', { hh: (Math.round(holidayHours * 100) / 100) }) : t('hrHolidayNo')) + ' · ' + t('hrHolidaySub');

    // Breakdown
    var rows = [];
    rows.push(row(tpl('bHourlyWeeklyHours', { h: (Math.round(hoursDay * 10) / 10), d: daysWeek }), (Math.round(weeklyHours * 10) / 10) + 'h'));
    rows.push(row(t('bHourlyHolidayHours'), (Math.round(holidayHours * 100) / 100) + 'h'));
    rows.push(row(t('bHourlyPaidHours'), monthlyPaidHours + 'h'));
    rows.push(row(t('hourlyWageLabel'), fmtWon(wage)));
    rows.push(row(tpl('bHourlyDaily', { h: (Math.round(hoursDay * 10) / 10) }), fmtWon(dailyWage)));
    rows.push(row(t('bHourlyWeeklyGross'), fmtWon(weeklyWage)));
    rows.push(row(t('bHourlyHolidayWeek'), fmtWon(holidayWeek)));
    rows.push(row(t('bHourlyHolidayMonth'), fmtWon(monthlyHoliday)));
    rows.push(row(t('bHourlyMonthlyGross'), fmtWon(monthlyGross), { total: true }));
    if (probation) {
      rows.push(row(t('bHourlyProbationMonthly'), fmtWon(monthlyProbation)));
      rows.push(row(t('bHourlyFirstYear'), fmtWon(monthlyProbation * 3 + monthlyGross * 9)));
    }
    rows.push(row(t('bHourlyAnnualGross'), fmtWon(annualGross)));
    rows.push(row(tpl('bHourlyTax', { tax: taxLabel }), taxAmount > 0 ? '-' + fmtWon(taxAmount) : t('bHourlyTaxNone'), { negative: taxAmount > 0 }));
    rows.push(row(t('bHourlyNetMonthly'), fmtWon(netMonthly), { total: true }));
    rows.push(row(t('bHourlyNetAnnual'), fmtWon(netMonthly * 12)));
    $('hourly-breakdown').innerHTML = breakdownHTML(t('resultBadge'), rows);

    var outRows = rows.slice();
    var inputs = [
      { label: t('hourlyWageLabel'), value: fmtWon(wage) },
      { label: t('hourlyHoursLabel'), value: String(hoursDay) },
      { label: t('hourlyDaysLabel'), value: String(daysWeek) },
      { label: t('hourlyProbationLabel'), value: probation ? 'ON' : 'OFF' },
      { label: t('hourlyTaxLabel'), value: taxLabel }
    ];
    state.results.hourly = {
      titleKey: 'hourlyTitle',
      inputs: inputs,
      rows: outRows,
      amount: netMonthly,
      event: { tab: 'hourly', wage: Math.round(wage), monthly_net: Math.round(netMonthly), hours: Math.round(monthlyPaidHours) }
    };
  }

  /* =====================================================================
   * 6. Calculations — Loan
   * ===================================================================== */

  function buildLoanSchedule(method, P, r, n, g) {
    var rows = [];
    var i, interest, principalPart, payment, paymentFixed = 0;
    var m = n - g;
    var balance = P;

    if (method === 'equal') {
      if (m > 0) {
        paymentFixed = r === 0 ? P / m : P * r / (1 - Math.pow(1 + r, -m));
      }
      for (i = 1; i <= n; i++) {
        interest = Math.round(balance * r);
        if (i <= g) {
          principalPart = 0;
          payment = interest;
        } else if (i === n) {
          principalPart = Math.round(balance);
          payment = principalPart + interest;
        } else {
          principalPart = Math.round(paymentFixed - interest);
          if (principalPart < 0) { principalPart = 0; }
          if (principalPart > balance) { principalPart = Math.round(balance); }
          payment = principalPart + interest;
        }
        balance = Math.round(balance - principalPart);
        rows.push({ no: i, payment: payment, principal: principalPart, interest: interest, balance: Math.max(0, balance) });
      }
    } else if (method === 'principal') {
      var per = m > 0 ? P / m : 0;
      for (i = 1; i <= n; i++) {
        interest = Math.round(balance * r);
        if (i <= g) {
          principalPart = 0;
          payment = interest;
        } else if (i === n) {
          principalPart = Math.round(balance);
          payment = principalPart + interest;
        } else {
          principalPart = Math.round(per);
          if (principalPart > balance) { principalPart = Math.round(balance); }
          payment = principalPart + interest;
        }
        balance = Math.round(balance - principalPart);
        rows.push({ no: i, payment: payment, principal: principalPart, interest: interest, balance: Math.max(0, balance) });
      }
    } else { // bullet
      for (i = 1; i <= n; i++) {
        interest = Math.round(P * r);
        principalPart = (i === n) ? Math.round(P) : 0;
        payment = principalPart + interest;
        rows.push({ no: i, payment: payment, principal: principalPart, interest: interest, balance: (i === n) ? 0 : Math.round(P) });
      }
    }

    var totalInterest = 0, totalPayment = 0;
    for (i = 0; i < rows.length; i++) {
      totalInterest += rows[i].interest;
      totalPayment += rows[i].payment;
    }
    return {
      rows: rows,
      first: rows.length ? rows[0].payment : 0,
      last: rows.length ? rows[rows.length - 1].payment : 0,
      totalInterest: totalInterest,
      totalPayment: totalPayment,
      avg: rows.length ? totalPayment / rows.length : 0
    };
  }

  function calcLoan() {
    var P = Math.max(0, num('loan-principal', 30000000));
    var annualRate = clamp(num('loan-rate', 4.5), 0, 100);
    var termVal = Math.max(1, Math.round(num('loan-term', 36)));
    var unitEl = $('loan-unit');
    var unit = unitEl ? unitEl.value : 'months';
    var n = unit === 'years' ? termVal * 12 : termVal;
    n = clamp(n, 1, 600);
    var graceEl = $('loan-grace');
    var g = clamp(Math.round(num('loan-grace', 0)), 0, Math.max(0, n - 1));
    var r = annualRate / 100 / 12;

    var methods = ['equal', 'principal', 'bullet'];
    var keys = { equal: 'loanMethodEqual', principal: 'loanMethodPrincipal', bullet: 'loanMethodBullet' };
    var res = {};
    var bestMethod = 'equal', bestInterest = Infinity;
    for (var i = 0; i < methods.length; i++) {
      res[methods[i]] = buildLoanSchedule(methods[i], P, r, n, g);
      if (res[methods[i]].totalInterest < bestInterest) {
        bestInterest = res[methods[i]].totalInterest;
        bestMethod = methods[i];
      }
    }

    // Compare table
    var html = '';
    for (i = 0; i < methods.length; i++) {
      var mth = methods[i];
      var d = res[mth];
      var isBest = mth === bestMethod && P > 0;
      var subFirst = '';
      if (g > 0) { subFirst = tpl('loanSubGrace', { g: g }); }
      if (mth === 'bullet') {
        subFirst = t('loanSubBullet').replace('{p}', fmtWon(P));
      }
      var subAvg = '';
      if (mth !== 'bullet' && g === 0) { subAvg = ''; }
      html += '<tr' + (isBest ? ' class="is-current"' : '') + ' data-method="' + mth + '">' +
        '<th>' + esc(t(keys[mth])) + (isBest ? '<span class="pill pill-best">' + esc(t('loanBestTag')) + '</span>' : '') + '</th>' +
        '<td class="num"><span class="val-main">' + fmtWon(d.first) + '</span>' + (subFirst ? '<span class="val-sub">' + esc(subFirst) + '</span>' : '') + '</td>' +
        '<td class="num"><span class="val-main">' + fmtWon(d.avg) + '</span></td>' +
        '<td class="num"><span class="val-main">' + fmtWon(d.totalInterest) + '</span></td>' +
        '<td class="num"><span class="val-main">' + fmtWon(d.totalPayment) + '</span><span class="val-sub">' + esc(tpl('loanSubLast', { last: fmtWon(d.last) })) + '</span></td>' +
        '</tr>';
    }
    var body = $('loan-compare-body');
    if (body) { body.innerHTML = html; }

    if (P > 0) {
      $('loan-best-interest').textContent = fmtWon(res[bestMethod].totalInterest);
      $('loan-best-name').textContent = tpl('loanBestStatus', {
        method: t(keys[bestMethod]), total: fmtWon(res[bestMethod].totalPayment), interest: fmtWon(res[bestMethod].totalInterest)
      });
    } else {
      $('loan-best-interest').textContent = fmtWon(0);
      $('loan-best-name').textContent = t('loanZeroNotice');
    }

    // Schedule
    var schedEl = qs('input[name="loan-schedule-method"]:checked');
    var schedMethod = schedEl ? schedEl.value : 'equal';
    if (methods.indexOf(schedMethod) === -1) { schedMethod = 'equal'; }
    var sd = res[schedMethod];
    var shtml = '';
    for (i = 0; i < sd.rows.length; i++) {
      var rw = sd.rows[i];
      shtml += '<tr><td>' + rw.no + '</td><td class="num">' + fmtNum(rw.payment) + '</td><td class="num">' + fmtNum(rw.principal) + '</td><td class="num">' + fmtNum(rw.interest) + '</td><td class="num">' + fmtNum(rw.balance) + '</td></tr>';
    }
    $('loan-schedule-body').innerHTML = shtml;
    $('loan-schedule-foot').textContent = tpl('loanScheduleFoot', {
      n: n, total: fmtWon(sd.totalPayment), interest: fmtWon(sd.totalInterest), last: fmtWon(sd.last)
    });
    var sc = $('loan-schedule-details');
    if (sc) { sc.setAttribute('data-method', schedMethod); }

    var inputs = [
      { label: t('loanPrincipalLabel'), value: fmtWon(P) },
      { label: t('loanRateLabel'), value: annualRate + '%' },
      { label: t('loanTermLabel'), value: n + ' (' + t('loanUnitMonths') + ')' },
      { label: t('loanGraceLabel'), value: g + ' (' + t('loanUnitMonths') + ')' }
    ];
    var outRows = [
      { label: t('loanStatusLine') ? tpl('loanStatusLine', { n: n, rate: annualRate, g: g, p: fmtWon(P) }) : '', value: '' }
    ];
    outRows = [];
    for (i = 0; i < methods.length; i++) {
      var mm = methods[i];
      var dd = res[mm];
      outRows.push({ label: t(keys[mm]) + ' — ' + t('loanColFirst'), value: fmtWon(dd.first) });
      outRows.push({ label: t(keys[mm]) + ' — ' + t('loanColAvg'), value: fmtWon(dd.avg) });
      outRows.push({ label: t(keys[mm]) + ' — ' + t('loanColInterest'), value: fmtWon(dd.totalInterest) });
      outRows.push({ label: t(keys[mm]) + ' — ' + t('loanColTotal'), value: fmtWon(dd.totalPayment) });
    }
    state.results.loan = {
      titleKey: 'loanTitle',
      inputs: inputs,
      rows: outRows,
      amount: res[bestMethod].totalInterest,
      event: { tab: 'loan', principal: Math.round(P), rate: annualRate, months: n, best: bestMethod, interest: Math.round(res[bestMethod].totalInterest) }
    };
  }

  /* =====================================================================
   * 7. Calculations — Savings
   * ===================================================================== */

  function calcSavings() {
    var mode = radioVal('savings-mode', 'monthly');
    var interestType = radioVal('savings-interest', 'simple');
    var taxEl = $('savings-tax');
    var taxType = taxEl ? taxEl.value : 'general';
    var taxRate = taxType === 'general' ? 0.154 : (taxType === 'preferential' ? 0.095 : 0);
    var taxKey = taxType === 'general' ? 'savingsTaxGeneral' : (taxType === 'preferential' ? 'savingsTaxPreferential' : 'savingsTaxExempt');
    var itKey = interestType === 'simple' ? 'savingsInterestSimple' : 'savingsInterestCompound';

    var amountEl = $('savings-amount');
    var amount = Math.max(0, num('savings-amount', mode === 'monthly' ? 300000 : 5000000));
    var rate = clamp(num('savings-rate', 3.5), 0, 100);
    var term = clamp(Math.round(num('savings-term', 12)), 1, 600);
    var r = rate / 100 / 12;

    var principalTotal, interestGross;
    if (mode === 'monthly') {
      principalTotal = amount * term;
      if (interestType === 'simple') {
        interestGross = amount * r * term * (term + 1) / 2;
      } else {
        var bal = 0;
        for (var k = 0; k < term; k++) { bal = (bal + amount) * (1 + r); }
        interestGross = bal - principalTotal;
      }
    } else {
      principalTotal = amount;
      if (interestType === 'simple') {
        interestGross = amount * (rate / 100) * term / 12;
      } else {
        interestGross = amount * (Math.pow(1 + r, term) - 1);
      }
    }
    interestGross = Math.round(interestGross);
    var taxAmt = Math.round(interestGross * taxRate);
    var netInterest = interestGross - taxAmt;
    var maturity = principalTotal + netInterest;
    var annualized = principalTotal > 0 ? (Math.pow(maturity / principalTotal, 12 / term) - 1) * 100 : 0;

    // Labels that depend on mode
    var amtLabel = $('savings-amount-label');
    if (amtLabel) { amtLabel.textContent = mode === 'monthly' ? t('savingsAmountMonthlyLabel') : t('savingsAmountLumpLabel'); }

    $('savings-maturity').textContent = fmtWon(maturity);
    var taxShort = taxType === 'general' ? '15.4%' : (taxType === 'preferential' ? '9.5%' : '0%');
    var status = mode === 'monthly'
      ? tpl('svStatusMonthly', { a: fmtWon(amount), n: term, it: t(itKey), tax: t(taxKey) })
      : tpl('svStatusLump', { a: fmtWon(amount), n: term, it: t(itKey), tax: t(taxKey) });
    $('savings-status').textContent = status;

    $('savings-principal').textContent = fmtWon(principalTotal);
    $('savings-interest-gross').textContent = fmtWon(interestGross);
    $('savings-tax-amount').textContent = taxAmt > 0 ? ('-' + fmtWon(taxAmt)) : fmtWon(0);
    $('savings-tax-sub').textContent = tpl('svTaxSub', { r: taxShort });
    $('savings-interest-net').textContent = fmtWon(netInterest);
    $('savings-yield-sub').textContent = tpl('svYieldSub', { y: pctStr(annualized, 2) });

    var rows = [];
    rows.push(row(t('bSvMethod'), mode === 'monthly' ? tpl('svMonthlyDesc', { a: fmtNum(amount), n: term }) : tpl('svLumpDesc', { a: fmtNum(amount), n: term })));
    rows.push(row(t('bSvRate'), tpl('svRateDesc', { r: rate, it: t(itKey) })));
    rows.push(row(t('bSvPrincipal'), fmtWon(principalTotal)));
    rows.push(row(t('bSvInterestGross'), fmtWon(interestGross)));
    rows.push(row(tpl('bSvTax', { r: taxShort }), taxAmt > 0 ? ('-' + fmtWon(taxAmt)) : fmtWon(0), { negative: taxAmt > 0 }));
    rows.push(row(t('bSvInterestNet'), fmtWon(netInterest)));
    rows.push(row(t('bSvMaturity'), fmtWon(maturity), { total: true }));
    rows.push(row(t('bSvYield'), pctStr(annualized, 2)));
    $('savings-breakdown').innerHTML = breakdownHTML(t('resultBadge'), rows);

    var inputs = [
      { label: t('savingsModeLabel'), value: mode === 'monthly' ? t('savingsModeMonthly') : t('savingsModeLump') },
      { label: mode === 'monthly' ? t('savingsAmountMonthlyLabel') : t('savingsAmountLumpLabel'), value: fmtWon(amount) },
      { label: t('savingsRateLabel'), value: rate + '%' },
      { label: t('savingsTermLabel'), value: String(term) },
      { label: t('savingsInterestLabel'), value: t(itKey) },
      { label: t('savingsTaxLabel'), value: t(taxKey) }
    ];
    state.results.savings = {
      titleKey: 'savingsTitle',
      inputs: inputs,
      rows: rows,
      amount: maturity,
      event: { tab: 'savings', mode: mode, amount: Math.round(amount), rate: rate, months: term, maturity: Math.round(maturity) }
    };
  }

  /* =====================================================================
   * 8. Recalc / summary / print / copy
   * ===================================================================== */

  function recalcAll() {
    try { calcSalary(); } catch (e) { if (window.console) { console.error('salary', e); } }
    try { calcHourly(); } catch (e) { if (window.console) { console.error('hourly', e); } }
    try { calcLoan(); } catch (e) { if (window.console) { console.error('loan', e); } }
    try { calcSavings(); } catch (e) { if (window.console) { console.error('savings', e); } }
  }

  function track(name, params) {
    try {
      if (typeof window.gtag === 'function') { window.gtag('event', name, params || {}); }
    } catch (e) { /* ignore */ }
  }

  function scheduleCalcEvent() {
    clearTimeout(state.calcTimer);
    state.calcTimer = setTimeout(function () {
      if (!state.initialized) { return; }
      var r = state.results[state.tab];
      if (!r || !r.event) { return; }
      var names = { salary: 'salary_calculate', hourly: 'hourly_calculate', loan: 'loan_calculate', savings: 'savings_calculate' };
      track(names[state.tab] || 'calculate', r.event);
    }, 700);
  }

  function breakdownHTML(title, rows) {
    var html = '<p class="breakdown-title">' + esc(title) + '</p><table class="breakdown-table"><tbody>';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.group) {
        html += '<tr class="breakdown-group"><th colspan="2">' + esc(r.group) + '</th></tr>';
      } else {
        html += '<tr' + (r.total ? ' class="breakdown-total"' : '') + '><th>' + esc(r.label) + '</th><td' + (r.negative ? ' class="is-negative"' : '') + '>' + esc(r.value) + '</td></tr>';
      }
    }
    html += '</tbody></table>';
    return html;
  }
  function row(label, value, opts) {
    var o = opts || {};
    return { label: label, value: value, negative: !!o.negative, total: !!o.total, group: o.group };
  }

  function summaryText(tab) {
    var r = state.results[tab];
    if (!r) { return ''; }
    var lines = ['[' + t(r.titleKey) + ']'];
    for (var i = 0; i < r.inputs.length; i++) { lines.push(r.inputs[i].label + ': ' + r.inputs[i].value); }
    lines.push('');
    for (var j = 0; j < r.rows.length; j++) {
      if (r.rows[j].group) { continue; }
      lines.push(r.rows[j].label + ': ' + r.rows[j].value);
    }
    lines.push('');
    lines.push(t('summaryFooter'));
    return lines.join('\n');
  }

  function printHTML(tab) {
    var r = state.results[tab];
    if (!r) { return ''; }
    var html = '<div class="print-sheet"><h1>' + esc(t(r.titleKey)) + '</h1><p class="print-meta">' + esc(t('printMeta')) + '</p>';
    html += '<h2>' + esc(t('printInputs')) + '</h2><table><tbody>';
    for (var i = 0; i < r.inputs.length; i++) { html += '<tr><th>' + esc(r.inputs[i].label) + '</th><td>' + esc(r.inputs[i].value) + '</td></tr>'; }
    html += '</tbody></table><h2>' + esc(t('printResults')) + '</h2><table><tbody>';
    for (var j = 0; j < r.rows.length; j++) {
      if (r.rows[j].group) { continue; }
      html += '<tr><th>' + esc(r.rows[j].label) + '</th><td>' + esc(r.rows[j].value) + '</td></tr>';
    }
    html += '</tbody></table><p class="print-fine">' + esc(t('printDisclaimer')) + '</p></div>';
    return html;
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = qs('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  function copySummary(tab) {
    var text = summaryText(tab);
    if (!text) { return; }
    track('copy_summary', { tab: tab });
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(ok ? t('copiedMsg') : t('copyFailedMsg'));
      } catch (e) { showToast(t('copyFailedMsg')); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { showToast(t('copiedMsg')); }, fallback);
    } else {
      fallback();
    }
  }

  function printTab(tab) {
    $('print-summary').innerHTML = printHTML(tab);
    track('print_summary', { tab: tab });
    window.print();
  }

  /* =====================================================================
   * 9. Language, theme, tabs
   * ===================================================================== */

  function updateThemeLabel() {
    var label = $('theme-label');
    var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (label) { label.textContent = isDark ? t('themeLight') : t('themeDark'); }
    var btn = $('theme-toggle');
    if (btn) {
      btn.setAttribute('aria-label', isDark
        ? (state.lang === 'ko' ? '라이트 테마로 전환' : 'Switch to light theme')
        : (state.lang === 'ko' ? '다크 테마로 전환' : 'Switch to dark theme'));
    }
  }

  function applyLang(lang) {
    state.lang = (lang === 'en') ? 'en' : 'ko';
    document.documentElement.lang = state.lang;
    var els = qsa('[data-i18n]');
    for (var i = 0; i < els.length; i++) {
      var key = els[i].getAttribute('data-i18n');
      var val = (I18N[state.lang] && I18N[state.lang][key] !== undefined) ? I18N[state.lang][key] : I18N.ko[key];
      if (val !== undefined) { els[i].textContent = val; }
    }
    document.title = META_TEXT[state.lang].title;
    var md = qs('meta[name="description"]');
    if (md) { md.setAttribute('content', META_TEXT[state.lang].desc); }
    var ogt = qs('meta[property="og:title"]');
    if (ogt) { ogt.setAttribute('content', META_TEXT[state.lang].title); }
    var ogd = qs('meta[property="og:description"]');
    if (ogd) { ogd.setAttribute('content', META_TEXT[state.lang].desc); }
    var langLabel = $('lang-label');
    if (langLabel) { langLabel.textContent = state.lang === 'ko' ? 'EN' : '한국어'; }
    var langBtn = $('lang-toggle');
    if (langBtn) {
      langBtn.setAttribute('aria-label', state.lang === 'ko' ? 'Switch to English' : '한국어로 전환');
      langBtn.setAttribute('title', state.lang === 'ko' ? 'English' : '한국어');
    }
    updateThemeLabel();
    recalcAll();
  }

  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    if (state.theme === 'dark') { document.documentElement.setAttribute('data-theme', 'dark'); }
    else { document.documentElement.removeAttribute('data-theme'); }
    updateThemeLabel();
  }

  function tabFromLocation() {
    var h = (location.hash || '').replace(/^#/, '').toLowerCase();
    if (TAB_IDS.indexOf(h) !== -1) { return h; }
    try {
      var p = new URLSearchParams(location.search).get('tab');
      if (p && TAB_IDS.indexOf(p.toLowerCase()) !== -1) { return p.toLowerCase(); }
    } catch (e) { /* ignore */ }
    return null;
  }

  function activateTab(tab, opts) {
    if (TAB_IDS.indexOf(tab) === -1) { tab = 'salary'; }
    state.tab = tab;
    var btns = qsa('.tab-btn');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-tab') === tab;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      btns[i].tabIndex = on ? 0 : -1;
      if (on) { btns[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
    var panels = qsa('.tab-panel');
    for (var j = 0; j < panels.length; j++) {
      var isOn = panels[j].getAttribute('data-panel') === tab;
      panels[j].hidden = !isOn;
      panels[j].classList.toggle('active', isOn);
    }
    var o = opts || {};
    if (!o.silent) {
      try { history.replaceState(null, '', '#' + tab); } catch (e) { location.hash = tab; }
    }
    if (!o.noTrack && state.initialized) { track('tab_switch', { tab: tab }); }
    scheduleCalcEvent();
  }

  /* =====================================================================
   * 10. Events & init
   * ===================================================================== */

  function handleModeSwaps(e) {
    var target = e.target;
    if (!target || !target.name) { return; }
    if (target.name === 'salary-mode') {
      var amt = $('salary-amount');
      if (!amt) { return; }
      var v = parseFloat(amt.value);
      if (target.value === 'monthly' && v === 50000000) { amt.value = '4000000'; }
      else if (target.value === 'annual' && v === 4000000) { amt.value = '50000000'; }
    }
    if (target.name === 'savings-mode') {
      var samt = $('savings-amount');
      if (!samt) { return; }
      var sv = parseFloat(samt.value);
      if (target.value === 'lump' && sv === 300000) { samt.value = '5000000'; }
      else if (target.value === 'monthly' && sv === 5000000) { samt.value = '300000'; }
    }
  }

  function bindEvents() {
    // tabs
    qsa('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { activateTab(btn.getAttribute('data-tab')); });
      btn.addEventListener('keydown', function (e) {
        var idx = TAB_IDS.indexOf(state.tab);
        var next = null;
        if (e.key === 'ArrowRight') { next = TAB_IDS[(idx + 1) % TAB_IDS.length]; }
        else if (e.key === 'ArrowLeft') { next = TAB_IDS[(idx - 1 + TAB_IDS.length) % TAB_IDS.length]; }
        else if (e.key === 'Home') { next = TAB_IDS[0]; }
        else if (e.key === 'End') { next = TAB_IDS[TAB_IDS.length - 1]; }
        if (next) {
          e.preventDefault();
          activateTab(next);
          var nb = qs('.tab-btn[data-tab="' + next + '"]');
          if (nb) { nb.focus(); }
        }
      });
    });

    window.addEventListener('hashchange', function () {
      var tab = tabFromLocation();
      if (tab && tab !== state.tab) { activateTab(tab, { silent: true }); }
    });

    // lang / theme
    $('lang-toggle').addEventListener('click', function () {
      var next = state.lang === 'ko' ? 'en' : 'ko';
      try { localStorage.setItem(STORE_LANG, next); } catch (e) { /* ignore */ }
      applyLang(next);
      track('lang_switch', { lang: next });
    });
    $('theme-toggle').addEventListener('click', function () {
      var next = state.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(STORE_THEME, next); } catch (e) { /* ignore */ }
      applyTheme(next);
      track('theme_switch', { theme: next });
    });

    // presets
    qsa('.preset-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-preset-salary');
        var annual = qs('input[name="salary-mode"][value="annual"]');
        if (annual) { annual.checked = true; }
        var amt = $('salary-amount');
        if (amt) { amt.value = val; }
        recalcAll();
        scheduleCalcEvent();
        track('preset_click', { preset: btn.getAttribute('data-preset-label') || val, amount: Number(val) });
      });
    });

    // forms: recalc on any input/change inside a tab panel
    function onFormChange(e) {
      if (!e.target) { return; }
      if (e.target.name === 'loan-schedule-method') {
        try { calcLoan(); } catch (err) { /* ignore */ }
        return;
      }
      if (e.target.closest && e.target.closest('.tab-panel')) {
        handleModeSwaps(e);
        recalcAll();
        scheduleCalcEvent();
      }
    }
    document.addEventListener('input', onFormChange);
    document.addEventListener('change', onFormChange);

    // prevent implicit form submission
    qsa('form').forEach(function (f) {
      f.addEventListener('submit', function (ev) { ev.preventDefault(); });
    });

    // delegated clicks: copy / print / affiliate / gumroad
    document.addEventListener('click', function (e) {
      if (!e.target.closest) { return; }
      var copyBtn = e.target.closest('.copy-btn');
      if (copyBtn) { copySummary(copyBtn.getAttribute('data-tab')); return; }
      var printBtn = e.target.closest('.print-btn');
      if (printBtn) { printTab(printBtn.getAttribute('data-tab')); return; }
      var gear = e.target.closest('.gear-card[data-affiliate]');
      if (gear) { track('affiliate_click', { item: gear.getAttribute('data-affiliate'), network: 'aliexpress' }); return; }
      var gum = e.target.closest('[data-gumroad]');
      if (gum) { track('gumroad_click', { item: gum.getAttribute('data-gumroad') }); return; }
    });

    window.addEventListener('beforeprint', function () {
      $('print-summary').innerHTML = printHTML(state.tab);
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* ignore */ });
      });
    }
  }

  function init() {
    // language: URL ?lang= > localStorage > default ko
    var lang = null;
    try { lang = new URLSearchParams(location.search).get('lang'); } catch (e) { lang = null; }
    if (lang !== 'ko' && lang !== 'en') {
      try { lang = localStorage.getItem(STORE_LANG); } catch (e2) { lang = null; }
    }
    if (lang !== 'ko' && lang !== 'en') { lang = DEFAULT_LANG; }
    state.lang = lang;

    // theme
    var theme = null;
    try { theme = localStorage.getItem(STORE_THEME); } catch (e3) { theme = null; }
    applyTheme(theme === 'dark' ? 'dark' : 'light');

    bindEvents();
    applyLang(lang);
    var y = $('year'); if (y) { y.textContent = String(new Date().getFullYear()); }

    var initialTab = tabFromLocation() || 'salary';
    state.initialized = true;
    activateTab(initialTab, { silent: true, noTrack: true });

    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
