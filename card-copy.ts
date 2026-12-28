// The words of the Work Status card.
import type { Locale } from './command-view.js';

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type CountKind = 'sections' | 'memories' | 'notes';

export type CardCopy = {
  context: string; system: string; history: string; memories: string; conversation: string; conversationSaved: string;
  tools: string; toolCalls: string; other: string; cache: string; compactsAt: string; compactionOff: string; compactionUnknown: string;
  dreamer: string; running: string; neverRan: string; historianIdle: string; historianRunning: string; queued: string;
  saved: string; old: string; noResponse: string; loading: string; unavailable: string;
  sections: Forms; memoryCount: Forms; notes: Forms;
};

const copy: Record<Locale, CardCopy> = {
  en: {
    context: 'Context', system: 'System', history: 'History', memories: 'Memories', conversation: 'Conversation',
    conversationSaved: 'Conversation, with history and memory text', tools: 'Tools', toolCalls: 'Tool calls', other: 'Other',
    cache: 'Cache', compactsAt: 'Compacts at {percent}', compactionOff: 'Compaction off', compactionUnknown: 'Compacting point unavailable',
    dreamer: 'Dreamer', running: 'Running', neverRan: 'No run yet', historianIdle: 'Historian idle', historianRunning: 'Historian running', queued: '{count} queued',
    saved: 'Saved values', old: 'Old values: the last read failed', noResponse: 'No response yet', loading: 'Loading…', unavailable: 'Magic Context data is unavailable',
    sections: { one: '{count} section', other: '{count} sections' }, memoryCount: { one: '{count} memory', other: '{count} memories' }, notes: { one: '{count} note', other: '{count} notes' },
  },
  es: {
    context: 'Contexto', system: 'Sistema', history: 'Historial', memories: 'Memorias', conversation: 'Conversación',
    conversationSaved: 'Conversación, con texto de historial y memoria', tools: 'Herramientas', toolCalls: 'Llamadas a herramientas', other: 'Otros',
    cache: 'Caché', compactsAt: 'Compacta al {percent}', compactionOff: 'Compactación desactivada', compactionUnknown: 'Punto de compactación no disponible',
    dreamer: 'Dreamer', running: 'En ejecución', neverRan: 'Sin ejecuciones', historianIdle: 'Historiador inactivo', historianRunning: 'Historiador en ejecución', queued: '{count} en cola',
    saved: 'Valores guardados', old: 'Valores antiguos: falló la última lectura', noResponse: 'Aún sin respuesta', loading: 'Cargando…', unavailable: 'Los datos de Magic Context no están disponibles',
    sections: { one: '{count} sección', other: '{count} secciones' }, memoryCount: { one: '{count} memoria', other: '{count} memorias' }, notes: { one: '{count} nota', other: '{count} notas' },
  },
  fr: {
    context: 'Contexte', system: 'Système', history: 'Historique', memories: 'Mémoires', conversation: 'Conversation',
    conversationSaved: 'Conversation, avec le texte d’historique et de mémoire', tools: 'Outils', toolCalls: 'Appels d’outils', other: 'Autre',
    cache: 'Cache', compactsAt: 'Compaction à {percent}', compactionOff: 'Compaction désactivée', compactionUnknown: 'Seuil de compaction indisponible',
    dreamer: 'Dreamer', running: 'En cours', neverRan: 'Aucune exécution', historianIdle: 'Historien inactif', historianRunning: 'Historien en cours', queued: '{count} en attente',
    saved: 'Valeurs enregistrées', old: 'Anciennes valeurs : la dernière lecture a échoué', noResponse: 'Pas encore de réponse', loading: 'Chargement…', unavailable: 'Les données de Magic Context sont indisponibles',
    sections: { one: '{count} section', other: '{count} sections' }, memoryCount: { one: '{count} mémoire', other: '{count} mémoires' }, notes: { one: '{count} note', other: '{count} notes' },
  },
  de: {
    context: 'Kontext', system: 'System', history: 'Verlauf', memories: 'Erinnerungen', conversation: 'Unterhaltung',
    conversationSaved: 'Unterhaltung, mit Verlaufs- und Erinnerungstext', tools: 'Tools', toolCalls: 'Tool-Aufrufe', other: 'Sonstiges',
    cache: 'Cache', compactsAt: 'Verdichtet bei {percent}', compactionOff: 'Verdichtung aus', compactionUnknown: 'Verdichtungspunkt nicht verfügbar',
    dreamer: 'Dreamer', running: 'Läuft', neverRan: 'Noch kein Lauf', historianIdle: 'Historian inaktiv', historianRunning: 'Historian läuft', queued: '{count} vorgemerkt',
    saved: 'Gespeicherte Werte', old: 'Alte Werte: letzter Abruf fehlgeschlagen', noResponse: 'Noch keine Antwort', loading: 'Wird geladen…', unavailable: 'Magic-Context-Daten sind nicht verfügbar',
    sections: { one: '{count} Abschnitt', other: '{count} Abschnitte' }, memoryCount: { one: '{count} Erinnerung', other: '{count} Erinnerungen' }, notes: { one: '{count} Notiz', other: '{count} Notizen' },
  },
  ja: {
    context: 'コンテキスト', system: 'システム', history: '履歴', memories: 'メモリ', conversation: '会話',
    conversationSaved: '会話（履歴とメモリの文章を含む）', tools: 'ツール', toolCalls: 'ツール呼び出し', other: 'その他',
    cache: 'キャッシュ', compactsAt: '{percent} で圧縮', compactionOff: '圧縮はオフ', compactionUnknown: '圧縮点は利用できません',
    dreamer: 'Dreamer', running: '実行中', neverRan: '未実行', historianIdle: 'Historian 待機中', historianRunning: 'Historian 実行中', queued: '待機 {count}',
    saved: '保存値', old: '古い値：最後の読み込みに失敗しました', noResponse: 'まだ応答がありません', loading: '読み込み中…', unavailable: 'Magic Context のデータを利用できません',
    sections: { other: '{count} セクション' }, memoryCount: { other: 'メモリ {count}' }, notes: { other: 'ノート {count}' },
  },
  ko: {
    context: '컨텍스트', system: '시스템', history: '기록', memories: '메모리', conversation: '대화',
    conversationSaved: '대화(기록 및 메모리 텍스트 포함)', tools: '도구', toolCalls: '도구 호출', other: '기타',
    cache: '캐시', compactsAt: '{percent}에서 압축', compactionOff: '압축 꺼짐', compactionUnknown: '압축 지점을 알 수 없음',
    dreamer: 'Dreamer', running: '실행 중', neverRan: '실행 기록 없음', historianIdle: 'Historian 대기 중', historianRunning: 'Historian 실행 중', queued: '대기 {count}',
    saved: '저장된 값', old: '이전 값: 마지막 읽기에 실패함', noResponse: '아직 응답 없음', loading: '불러오는 중…', unavailable: 'Magic Context 데이터를 사용할 수 없음',
    sections: { other: '섹션 {count}개' }, memoryCount: { other: '메모리 {count}개' }, notes: { other: '노트 {count}개' },
  },
  pl: {
    context: 'Kontekst', system: 'System', history: 'Historia', memories: 'Wspomnienia', conversation: 'Rozmowa',
    conversationSaved: 'Rozmowa z tekstem historii i pamięci', tools: 'Narzędzia', toolCalls: 'Wywołania narzędzi', other: 'Inne',
    cache: 'Pamięć podręczna', compactsAt: 'Kompaktuje przy {percent}', compactionOff: 'Kompaktowanie wyłączone', compactionUnknown: 'Próg kompaktowania niedostępny',
    dreamer: 'Dreamer', running: 'W toku', neverRan: 'Brak uruchomień', historianIdle: 'Historian bezczynny', historianRunning: 'Historian działa', queued: 'w kolejce: {count}',
    saved: 'Zapisane wartości', old: 'Stare wartości: ostatni odczyt się nie powiódł', noResponse: 'Brak odpowiedzi', loading: 'Wczytywanie…', unavailable: 'Dane Magic Context są niedostępne',
    sections: { one: '{count} sekcja', few: '{count} sekcje', many: '{count} sekcji', other: '{count} sekcji' },
    memoryCount: { one: '{count} wspomnienie', few: '{count} wspomnienia', many: '{count} wspomnień', other: '{count} wspomnienia' },
    notes: { one: '{count} notatka', few: '{count} notatki', many: '{count} notatek', other: '{count} notatki' },
  },
  'pt-BR': {
    context: 'Contexto', system: 'Sistema', history: 'Histórico', memories: 'Memórias', conversation: 'Conversa',
    conversationSaved: 'Conversa, com texto de histórico e memória', tools: 'Ferramentas', toolCalls: 'Chamadas de ferramentas', other: 'Outros',
    cache: 'Cache', compactsAt: 'Compacta em {percent}', compactionOff: 'Compactação desativada', compactionUnknown: 'Ponto de compactação indisponível',
    dreamer: 'Dreamer', running: 'Em execução', neverRan: 'Nenhuma execução', historianIdle: 'Historiador ocioso', historianRunning: 'Historiador em execução', queued: '{count} na fila',
    saved: 'Valores salvos', old: 'Valores antigos: a última leitura falhou', noResponse: 'Ainda sem resposta', loading: 'Carregando…', unavailable: 'Os dados do Magic Context não estão disponíveis',
    sections: { one: '{count} seção', other: '{count} seções' }, memoryCount: { one: '{count} memória', other: '{count} memórias' }, notes: { one: '{count} nota', other: '{count} notas' },
  },
  tr: {
    context: 'Bağlam', system: 'Sistem', history: 'Geçmiş', memories: 'Anılar', conversation: 'Konuşma',
    conversationSaved: 'Konuşma, geçmiş ve bellek metniyle birlikte', tools: 'Araçlar', toolCalls: 'Araç çağrıları', other: 'Diğer',
    cache: 'Önbellek', compactsAt: '{percent} düzeyinde sıkıştırır', compactionOff: 'Sıkıştırma kapalı', compactionUnknown: 'Sıkıştırma noktası kullanılamıyor',
    dreamer: 'Dreamer', running: 'Çalışıyor', neverRan: 'Henüz çalışmadı', historianIdle: 'Historian boşta', historianRunning: 'Historian çalışıyor', queued: '{count} sırada',
    saved: 'Kayıtlı değerler', old: 'Eski değerler: son okuma başarısız', noResponse: 'Henüz yanıt yok', loading: 'Yükleniyor…', unavailable: 'Magic Context verileri kullanılamıyor',
    sections: { other: '{count} bölüm' }, memoryCount: { other: '{count} anı' }, notes: { other: '{count} not' },
  },
  uk: {
    context: 'Контекст', system: 'Система', history: 'Історія', memories: 'Спогади', conversation: 'Розмова',
    conversationSaved: 'Розмова з текстом історії та пам’яті', tools: 'Інструменти', toolCalls: 'Виклики інструментів', other: 'Інше',
    cache: 'Кеш', compactsAt: 'Стискає на {percent}', compactionOff: 'Стиснення вимкнено', compactionUnknown: 'Точка стиснення недоступна',
    dreamer: 'Dreamer', running: 'Триває', neverRan: 'Ще не запускалося', historianIdle: 'Historian неактивний', historianRunning: 'Historian працює', queued: 'у черзі: {count}',
    saved: 'Збережені значення', old: 'Старі значення: останнє читання не вдалося', noResponse: 'Відповіді ще немає', loading: 'Завантаження…', unavailable: 'Дані Magic Context недоступні',
    sections: { one: '{count} розділ', few: '{count} розділи', many: '{count} розділів', other: '{count} розділу' },
    memoryCount: { one: '{count} спогад', few: '{count} спогади', many: '{count} спогадів', other: '{count} спогаду' },
    notes: { one: '{count} нотатка', few: '{count} нотатки', many: '{count} нотаток', other: '{count} нотатки' },
  },
  'zh-CN': {
    context: '上下文', system: '系统', history: '历史', memories: '记忆', conversation: '对话',
    conversationSaved: '对话（含历史与记忆文本）', tools: '工具', toolCalls: '工具调用', other: '其他',
    cache: '缓存', compactsAt: '{percent} 时压缩', compactionOff: '压缩已关闭', compactionUnknown: '压缩点不可用',
    dreamer: 'Dreamer', running: '运行中', neverRan: '尚未运行', historianIdle: 'Historian 空闲', historianRunning: 'Historian 运行中', queued: '排队 {count}',
    saved: '已保存的值', old: '旧值：上次读取失败', noResponse: '尚无回复', loading: '加载中…', unavailable: 'Magic Context 数据不可用',
    sections: { other: '{count} 个分段' }, memoryCount: { other: '{count} 条记忆' }, notes: { other: '{count} 条笔记' },
  },
  'zh-TW': {
    context: '脈絡', system: '系統', history: '歷史', memories: '記憶', conversation: '對話',
    conversationSaved: '對話（含歷史與記憶文字）', tools: '工具', toolCalls: '工具呼叫', other: '其他',
    cache: '快取', compactsAt: '{percent} 時壓縮', compactionOff: '壓縮已關閉', compactionUnknown: '壓縮點無法取得',
    dreamer: 'Dreamer', running: '執行中', neverRan: '尚未執行', historianIdle: 'Historian 閒置', historianRunning: 'Historian 執行中', queued: '排隊 {count}',
    saved: '已儲存的值', old: '舊值：上次讀取失敗', noResponse: '尚無回覆', loading: '載入中…', unavailable: 'Magic Context 資料無法取得',
    sections: { other: '{count} 個區段' }, memoryCount: { other: '{count} 則記憶' }, notes: { other: '{count} 則筆記' },
  },
};

export const cardText = (locale: Locale): CardCopy => copy[locale];

export const countText = (locale: Locale, kind: CountKind, count: number): string => {
  const forms = copy[locale][kind === 'memories' ? 'memoryCount' : kind];
  return (forms[new Intl.PluralRules(locale).select(count)] ?? forms.other).replace('{count}', String(count));
};
