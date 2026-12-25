// Text of the User directives view in the 12 OpenChamber locales.
import type { Locale } from '../command-view.js';

const en = {
  tabDirectives: 'User Directives',
  directiveCounts: '{active} active · {dismissed} dismissed',
  filterStatus: 'Status',
  filterAll: 'All',
  filterActive: 'Active',
  filterDismissed: 'Dismissed',
  candidatesHeading: 'Candidates ({count})',
  candidatesUnavailable: 'The candidates are unavailable.',
  noDirectives: 'No directives.',
  noCandidates: 'No candidates.',
  promoted: 'Promoted {age}',
  fromCandidates: 'From candidates {ids}',
  created: 'Created {age}',
  session: 'Session {id}',
  compartmentRange: 'Compartments {range}',
};

// Every locale has every key of `en`, or the type check fails.
export const directivesCopy: Record<Locale, typeof en> = {
  en,
  es: {
    tabDirectives: 'Directivas del usuario', directiveCounts: '{active} activas · {dismissed} descartadas', filterStatus: 'Estado',
    filterAll: 'Todas', filterActive: 'Activas', filterDismissed: 'Descartadas', candidatesHeading: 'Candidatas ({count})',
    candidatesUnavailable: 'Las candidatas no están disponibles.', noDirectives: 'No hay directivas.', noCandidates: 'No hay candidatas.',
    promoted: 'Promovida {age}', fromCandidates: 'De las candidatas {ids}', created: 'Creada {age}', session: 'Sesión {id}',
    compartmentRange: 'Segmentos {range}',
  },
  fr: {
    tabDirectives: 'Directives de l’utilisateur', directiveCounts: '{active} actives · {dismissed} écartées', filterStatus: 'État',
    filterAll: 'Toutes', filterActive: 'Actives', filterDismissed: 'Écartées', candidatesHeading: 'Candidates ({count})',
    candidatesUnavailable: 'Les candidates sont indisponibles.', noDirectives: 'Aucune directive.', noCandidates: 'Aucune candidate.',
    promoted: 'Promue {age}', fromCandidates: 'Issue des candidates {ids}', created: 'Créée {age}', session: 'Session {id}',
    compartmentRange: 'Segments {range}',
  },
  de: {
    tabDirectives: 'Benutzervorgaben', directiveCounts: '{active} aktiv · {dismissed} verworfen', filterStatus: 'Status',
    filterAll: 'Alle', filterActive: 'Aktiv', filterDismissed: 'Verworfen', candidatesHeading: 'Kandidaten ({count})',
    candidatesUnavailable: 'Die Kandidaten sind nicht verfügbar.', noDirectives: 'Keine Vorgaben.', noCandidates: 'Keine Kandidaten.',
    promoted: 'Übernommen {age}', fromCandidates: 'Aus den Kandidaten {ids}', created: 'Erstellt {age}', session: 'Sitzung {id}',
    compartmentRange: 'Abschnitte {range}',
  },
  ja: {
    tabDirectives: 'ユーザー指示', directiveCounts: '有効 {active} · 却下 {dismissed}', filterStatus: '状態',
    filterAll: 'すべて', filterActive: '有効', filterDismissed: '却下', candidatesHeading: '候補（{count}）',
    candidatesUnavailable: '候補は利用できません。', noDirectives: '指示はありません。', noCandidates: '候補はありません。',
    promoted: '{age}に昇格', fromCandidates: '元の候補 {ids}', created: '{age}に作成', session: 'セッション {id}',
    compartmentRange: 'コンパートメント {range}',
  },
  ko: {
    tabDirectives: '사용자 지시', directiveCounts: '활성 {active} · 해제 {dismissed}', filterStatus: '상태',
    filterAll: '전체', filterActive: '활성', filterDismissed: '해제', candidatesHeading: '후보 ({count})',
    candidatesUnavailable: '후보를 사용할 수 없습니다.', noDirectives: '지시가 없습니다.', noCandidates: '후보가 없습니다.',
    promoted: '{age} 승격', fromCandidates: '원본 후보 {ids}', created: '{age} 생성', session: '세션 {id}',
    compartmentRange: '구획 {range}',
  },
  pl: {
    tabDirectives: 'Dyrektywy użytkownika', directiveCounts: 'aktywne: {active} · odrzucone: {dismissed}', filterStatus: 'Stan',
    filterAll: 'Wszystkie', filterActive: 'Aktywne', filterDismissed: 'Odrzucone', candidatesHeading: 'Kandydaci ({count})',
    candidatesUnavailable: 'Kandydaci są niedostępni.', noDirectives: 'Brak dyrektyw.', noCandidates: 'Brak kandydatów.',
    promoted: 'Awansowano {age}', fromCandidates: 'Z kandydatów {ids}', created: 'Utworzono {age}', session: 'Sesja {id}',
    compartmentRange: 'Segmenty {range}',
  },
  'pt-BR': {
    tabDirectives: 'Diretivas do usuário', directiveCounts: '{active} ativas · {dismissed} dispensadas', filterStatus: 'Estado',
    filterAll: 'Todas', filterActive: 'Ativas', filterDismissed: 'Dispensadas', candidatesHeading: 'Candidatas ({count})',
    candidatesUnavailable: 'As candidatas estão indisponíveis.', noDirectives: 'Nenhuma diretiva.', noCandidates: 'Nenhuma candidata.',
    promoted: 'Promovida {age}', fromCandidates: 'Das candidatas {ids}', created: 'Criada {age}', session: 'Sessão {id}',
    compartmentRange: 'Segmentos {range}',
  },
  tr: {
    tabDirectives: 'Kullanıcı yönergeleri', directiveCounts: '{active} etkin · {dismissed} reddedilmiş', filterStatus: 'Durum',
    filterAll: 'Tümü', filterActive: 'Etkin', filterDismissed: 'Reddedilmiş', candidatesHeading: 'Adaylar ({count})',
    candidatesUnavailable: 'Adaylar kullanılamıyor.', noDirectives: 'Yönerge yok.', noCandidates: 'Aday yok.',
    promoted: '{age} yükseltildi', fromCandidates: '{ids} numaralı adaylardan', created: '{age} oluşturuldu', session: 'Oturum {id}',
    compartmentRange: 'Bölmeler {range}',
  },
  uk: {
    tabDirectives: 'Директиви користувача', directiveCounts: 'активні: {active} · відхилені: {dismissed}', filterStatus: 'Стан',
    filterAll: 'Усі', filterActive: 'Активні', filterDismissed: 'Відхилені', candidatesHeading: 'Кандидати ({count})',
    candidatesUnavailable: 'Кандидати недоступні.', noDirectives: 'Директив немає.', noCandidates: 'Кандидатів немає.',
    promoted: 'Підвищено {age}', fromCandidates: 'З кандидатів {ids}', created: 'Створено {age}', session: 'Сеанс {id}',
    compartmentRange: 'Сегменти {range}',
  },
  'zh-CN': {
    tabDirectives: '用户指令', directiveCounts: '{active} 条生效 · {dismissed} 条已忽略', filterStatus: '状态',
    filterAll: '全部', filterActive: '生效', filterDismissed: '已忽略', candidatesHeading: '候选（{count}）',
    candidatesUnavailable: '无法获取候选。', noDirectives: '没有指令。', noCandidates: '没有候选。',
    promoted: '{age}提升', fromCandidates: '来自候选 {ids}', created: '{age}创建', session: '会话 {id}',
    compartmentRange: '分段 {range}',
  },
  'zh-TW': {
    tabDirectives: '使用者指令', directiveCounts: '{active} 則啟用 · {dismissed} 則已忽略', filterStatus: '狀態',
    filterAll: '全部', filterActive: '啟用', filterDismissed: '已忽略', candidatesHeading: '候選（{count}）',
    candidatesUnavailable: '無法取得候選。', noDirectives: '沒有指令。', noCandidates: '沒有候選。',
    promoted: '{age}升級', fromCandidates: '來自候選 {ids}', created: '{age}建立', session: '工作階段 {id}',
    compartmentRange: '分段 {range}',
  },
};
