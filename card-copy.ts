// The words of the Work Status card.
import type { Locale } from './command-view.js';
import type { RepositoryOperation } from './shared.js';

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type CountKind = 'sections' | 'memories' | 'notes' | 'changedFiles';

export type CardCopy = {
  context: string; system: string; history: string; storedHistory: string; memories: string; conversation: string; conversationSaved: string;
  tools: string; toolCalls: string; other: string; cache: string; compactsAt: string; compactionOff: string; compactionUnknown: string;
  dreamer: string; running: string; historianIdle: string; historianRunning: string; queued: string;
  saved: string; old: string; noResponse: string; loading: string; unavailable: string;
  sections: Forms; memoryCount: Forms; notes: Forms;
  // The words of the built-in card.
  changedFiles: Forms; operations: Record<RepositoryOperation, string>; costSplit: string; openGit: string; openChanges: string;
};

const copy: Record<Locale, CardCopy> = {
  en: {
    context: 'Context', system: 'System', history: 'History', storedHistory: 'Stored history', memories: 'Memories', conversation: 'Conversation',
    conversationSaved: 'Conversation, with history and memory text', tools: 'Tools', toolCalls: 'Tool calls', other: 'Other',
    cache: 'Cache', compactsAt: 'Compacts at {percent}', compactionOff: 'Compaction off', compactionUnknown: 'Compacting point unavailable',
    dreamer: 'Dreamer', running: 'Running', historianIdle: 'Historian idle', historianRunning: 'Historian running', queued: '{count} queued',
    saved: 'Saved values', old: 'Old values: the last read failed', noResponse: 'No response yet', loading: 'Loading…', unavailable: 'Magic Context data is unavailable',
    sections: { one: '{count} section', other: '{count} sections' }, memoryCount: { one: '{count} memory', other: '{count} memories' }, notes: { one: '{count} note', other: '{count} notes' },
    changedFiles: { one: '{count} file changed', other: '{count} files changed' },
    operations: { merge: 'Merge in progress', rebase: 'Rebase in progress', 'cherry-pick': 'Cherry-pick in progress', revert: 'Revert in progress', bisect: 'Bisect in progress' },
    costSplit: 'Session {session} · Subagents {subagents}', openGit: 'Open Git panel', openChanges: 'Open changes',
  },
  es: {
    context: 'Contexto', system: 'Sistema', history: 'Historial', storedHistory: 'Historial guardado', memories: 'Memorias', conversation: 'Conversación',
    conversationSaved: 'Conversación, con texto de historial y memoria', tools: 'Herramientas', toolCalls: 'Llamadas a herramientas', other: 'Otros',
    cache: 'Caché', compactsAt: 'Compacta al {percent}', compactionOff: 'Compactación desactivada', compactionUnknown: 'Punto de compactación no disponible',
    dreamer: 'Dreamer', running: 'En ejecución', historianIdle: 'Historiador inactivo', historianRunning: 'Historiador en ejecución', queued: '{count} en cola',
    saved: 'Valores guardados', old: 'Valores antiguos: falló la última lectura', noResponse: 'Aún sin respuesta', loading: 'Cargando…', unavailable: 'Los datos de Magic Context no están disponibles',
    sections: { one: '{count} sección', other: '{count} secciones' }, memoryCount: { one: '{count} memoria', other: '{count} memorias' }, notes: { one: '{count} nota', other: '{count} notas' },
    changedFiles: { one: '{count} archivo modificado', other: '{count} archivos modificados' },
    operations: { merge: 'Fusión en curso', rebase: 'Rebase en curso', 'cherry-pick': 'Cherry-pick en curso', revert: 'Reversión en curso', bisect: 'Bisect en curso' },
    costSplit: 'Sesión {session} · Subagentes {subagents}', openGit: 'Abrir panel de Git', openChanges: 'Abrir cambios',
  },
  fr: {
    context: 'Contexte', system: 'Système', history: 'Historique', storedHistory: 'Historique stocké', memories: 'Mémoires', conversation: 'Conversation',
    conversationSaved: 'Conversation, avec le texte d’historique et de mémoire', tools: 'Outils', toolCalls: 'Appels d’outils', other: 'Autre',
    cache: 'Cache', compactsAt: 'Compaction à {percent}', compactionOff: 'Compaction désactivée', compactionUnknown: 'Seuil de compaction indisponible',
    dreamer: 'Dreamer', running: 'En cours', historianIdle: 'Historien inactif', historianRunning: 'Historien en cours', queued: '{count} en attente',
    saved: 'Valeurs enregistrées', old: 'Anciennes valeurs : la dernière lecture a échoué', noResponse: 'Pas encore de réponse', loading: 'Chargement…', unavailable: 'Les données de Magic Context sont indisponibles',
    sections: { one: '{count} section', other: '{count} sections' }, memoryCount: { one: '{count} mémoire', other: '{count} mémoires' }, notes: { one: '{count} note', other: '{count} notes' },
    changedFiles: { one: '{count} fichier modifié', other: '{count} fichiers modifiés' },
    operations: { merge: 'Fusion en cours', rebase: 'Rebase en cours', 'cherry-pick': 'Cherry-pick en cours', revert: 'Revert en cours', bisect: 'Bisect en cours' },
    costSplit: 'Session {session} · Sous-agents {subagents}', openGit: 'Ouvrir le panneau Git', openChanges: 'Ouvrir les modifications',
  },
  de: {
    context: 'Kontext', system: 'System', history: 'Verlauf', storedHistory: 'Gespeicherter Verlauf', memories: 'Erinnerungen', conversation: 'Unterhaltung',
    conversationSaved: 'Unterhaltung, mit Verlaufs- und Erinnerungstext', tools: 'Tools', toolCalls: 'Tool-Aufrufe', other: 'Sonstiges',
    cache: 'Cache', compactsAt: 'Verdichtet bei {percent}', compactionOff: 'Verdichtung aus', compactionUnknown: 'Verdichtungspunkt nicht verfügbar',
    dreamer: 'Dreamer', running: 'Läuft', historianIdle: 'Historian inaktiv', historianRunning: 'Historian läuft', queued: '{count} vorgemerkt',
    saved: 'Gespeicherte Werte', old: 'Alte Werte: letzter Abruf fehlgeschlagen', noResponse: 'Noch keine Antwort', loading: 'Wird geladen…', unavailable: 'Magic-Context-Daten sind nicht verfügbar',
    sections: { one: '{count} Abschnitt', other: '{count} Abschnitte' }, memoryCount: { one: '{count} Erinnerung', other: '{count} Erinnerungen' }, notes: { one: '{count} Notiz', other: '{count} Notizen' },
    changedFiles: { one: '{count} Datei geändert', other: '{count} Dateien geändert' },
    operations: { merge: 'Merge läuft', rebase: 'Rebase läuft', 'cherry-pick': 'Cherry-Pick läuft', revert: 'Revert läuft', bisect: 'Bisect läuft' },
    costSplit: 'Sitzung {session} · Unteragenten {subagents}', openGit: 'Git-Panel öffnen', openChanges: 'Änderungen öffnen',
  },
  ja: {
    context: 'コンテキスト', system: 'システム', history: '履歴', storedHistory: '保存済み履歴', memories: 'メモリ', conversation: '会話',
    conversationSaved: '会話（履歴とメモリの文章を含む）', tools: 'ツール', toolCalls: 'ツール呼び出し', other: 'その他',
    cache: 'キャッシュ', compactsAt: '{percent} で圧縮', compactionOff: '圧縮はオフ', compactionUnknown: '圧縮点は利用できません',
    dreamer: 'Dreamer', running: '実行中', historianIdle: 'Historian 待機中', historianRunning: 'Historian 実行中', queued: '待機 {count}',
    saved: '保存値', old: '古い値：最後の読み込みに失敗しました', noResponse: 'まだ応答がありません', loading: '読み込み中…', unavailable: 'Magic Context のデータを利用できません',
    sections: { other: '{count} セクション' }, memoryCount: { other: 'メモリ {count}' }, notes: { other: 'ノート {count}' },
    changedFiles: { other: '{count} 件のファイルを変更' },
    operations: { merge: 'マージ実行中', rebase: 'リベース実行中', 'cherry-pick': 'チェリーピック実行中', revert: 'リバート実行中', bisect: '二分探索実行中' },
    costSplit: 'セッション {session} · サブエージェント {subagents}', openGit: 'Git パネルを開く', openChanges: '変更を開く',
  },
  ko: {
    context: '컨텍스트', system: '시스템', history: '기록', storedHistory: '저장된 기록', memories: '메모리', conversation: '대화',
    conversationSaved: '대화(기록 및 메모리 텍스트 포함)', tools: '도구', toolCalls: '도구 호출', other: '기타',
    cache: '캐시', compactsAt: '{percent}에서 압축', compactionOff: '압축 꺼짐', compactionUnknown: '압축 지점을 알 수 없음',
    dreamer: 'Dreamer', running: '실행 중', historianIdle: 'Historian 대기 중', historianRunning: 'Historian 실행 중', queued: '대기 {count}',
    saved: '저장된 값', old: '이전 값: 마지막 읽기에 실패함', noResponse: '아직 응답 없음', loading: '불러오는 중…', unavailable: 'Magic Context 데이터를 사용할 수 없음',
    sections: { other: '섹션 {count}개' }, memoryCount: { other: '메모리 {count}개' }, notes: { other: '노트 {count}개' },
    changedFiles: { other: '파일 {count}개 변경됨' },
    operations: { merge: '병합 진행 중', rebase: '리베이스 진행 중', 'cherry-pick': '체리픽 진행 중', revert: '되돌리기 진행 중', bisect: '이분 탐색 진행 중' },
    costSplit: '세션 {session} · 서브 에이전트 {subagents}', openGit: 'Git 패널 열기', openChanges: '변경 사항 열기',
  },
  pl: {
    context: 'Kontekst', system: 'System', history: 'Historia', storedHistory: 'Zapisana historia', memories: 'Wspomnienia', conversation: 'Rozmowa',
    conversationSaved: 'Rozmowa z tekstem historii i pamięci', tools: 'Narzędzia', toolCalls: 'Wywołania narzędzi', other: 'Inne',
    cache: 'Pamięć podręczna', compactsAt: 'Kompaktuje przy {percent}', compactionOff: 'Kompaktowanie wyłączone', compactionUnknown: 'Próg kompaktowania niedostępny',
    dreamer: 'Dreamer', running: 'W toku', historianIdle: 'Historian bezczynny', historianRunning: 'Historian działa', queued: 'w kolejce: {count}',
    saved: 'Zapisane wartości', old: 'Stare wartości: ostatni odczyt się nie powiódł', noResponse: 'Brak odpowiedzi', loading: 'Wczytywanie…', unavailable: 'Dane Magic Context są niedostępne',
    sections: { one: '{count} sekcja', few: '{count} sekcje', many: '{count} sekcji', other: '{count} sekcji' },
    memoryCount: { one: '{count} wspomnienie', few: '{count} wspomnienia', many: '{count} wspomnień', other: '{count} wspomnienia' },
    notes: { one: '{count} notatka', few: '{count} notatki', many: '{count} notatek', other: '{count} notatki' },
    changedFiles: { one: 'Zmieniono {count} plik', few: 'Zmieniono {count} pliki', many: 'Zmieniono {count} plików', other: 'Zmieniono {count} pliku' },
    operations: { merge: 'Trwa scalanie', rebase: 'Trwa rebase', 'cherry-pick': 'Trwa cherry-pick', revert: 'Trwa cofanie', bisect: 'Trwa bisect' },
    costSplit: 'Sesja {session} · Podagenci {subagents}', openGit: 'Otwórz panel Git', openChanges: 'Otwórz zmiany',
  },
  'pt-BR': {
    context: 'Contexto', system: 'Sistema', history: 'Histórico', storedHistory: 'Histórico salvo', memories: 'Memórias', conversation: 'Conversa',
    conversationSaved: 'Conversa, com texto de histórico e memória', tools: 'Ferramentas', toolCalls: 'Chamadas de ferramentas', other: 'Outros',
    cache: 'Cache', compactsAt: 'Compacta em {percent}', compactionOff: 'Compactação desativada', compactionUnknown: 'Ponto de compactação indisponível',
    dreamer: 'Dreamer', running: 'Em execução', historianIdle: 'Historiador ocioso', historianRunning: 'Historiador em execução', queued: '{count} na fila',
    saved: 'Valores salvos', old: 'Valores antigos: a última leitura falhou', noResponse: 'Ainda sem resposta', loading: 'Carregando…', unavailable: 'Os dados do Magic Context não estão disponíveis',
    sections: { one: '{count} seção', other: '{count} seções' }, memoryCount: { one: '{count} memória', other: '{count} memórias' }, notes: { one: '{count} nota', other: '{count} notas' },
    changedFiles: { one: '{count} arquivo alterado', other: '{count} arquivos alterados' },
    operations: { merge: 'Merge em andamento', rebase: 'Rebase em andamento', 'cherry-pick': 'Cherry-pick em andamento', revert: 'Revert em andamento', bisect: 'Bisect em andamento' },
    costSplit: 'Sessão {session} · Subagentes {subagents}', openGit: 'Abrir painel do Git', openChanges: 'Abrir alterações',
  },
  tr: {
    context: 'Bağlam', system: 'Sistem', history: 'Geçmiş', storedHistory: 'Kaydedilmiş geçmiş', memories: 'Anılar', conversation: 'Konuşma',
    conversationSaved: 'Konuşma, geçmiş ve bellek metniyle birlikte', tools: 'Araçlar', toolCalls: 'Araç çağrıları', other: 'Diğer',
    cache: 'Önbellek', compactsAt: '{percent} düzeyinde sıkıştırır', compactionOff: 'Sıkıştırma kapalı', compactionUnknown: 'Sıkıştırma noktası kullanılamıyor',
    dreamer: 'Dreamer', running: 'Çalışıyor', historianIdle: 'Historian boşta', historianRunning: 'Historian çalışıyor', queued: '{count} sırada',
    saved: 'Kayıtlı değerler', old: 'Eski değerler: son okuma başarısız', noResponse: 'Henüz yanıt yok', loading: 'Yükleniyor…', unavailable: 'Magic Context verileri kullanılamıyor',
    sections: { other: '{count} bölüm' }, memoryCount: { other: '{count} anı' }, notes: { other: '{count} not' },
    changedFiles: { other: '{count} dosya değişti' },
    operations: { merge: 'Merge devam ediyor', rebase: 'Rebase devam ediyor', 'cherry-pick': 'Cherry-pick devam ediyor', revert: 'Revert devam ediyor', bisect: 'Bisect devam ediyor' },
    costSplit: 'Session {session} · Subagent’ler {subagents}', openGit: 'Git panelini aç', openChanges: 'Değişiklikleri aç',
  },
  uk: {
    context: 'Контекст', system: 'Система', history: 'Історія', storedHistory: 'Збережена історія', memories: 'Спогади', conversation: 'Розмова',
    conversationSaved: 'Розмова з текстом історії та пам’яті', tools: 'Інструменти', toolCalls: 'Виклики інструментів', other: 'Інше',
    cache: 'Кеш', compactsAt: 'Стискає на {percent}', compactionOff: 'Стиснення вимкнено', compactionUnknown: 'Точка стиснення недоступна',
    dreamer: 'Dreamer', running: 'Триває', historianIdle: 'Historian неактивний', historianRunning: 'Historian працює', queued: 'у черзі: {count}',
    saved: 'Збережені значення', old: 'Старі значення: останнє читання не вдалося', noResponse: 'Відповіді ще немає', loading: 'Завантаження…', unavailable: 'Дані Magic Context недоступні',
    sections: { one: '{count} розділ', few: '{count} розділи', many: '{count} розділів', other: '{count} розділу' },
    memoryCount: { one: '{count} спогад', few: '{count} спогади', many: '{count} спогадів', other: '{count} спогаду' },
    notes: { one: '{count} нотатка', few: '{count} нотатки', many: '{count} нотаток', other: '{count} нотатки' },
    changedFiles: { one: 'Змінено {count} файл', few: 'Змінено {count} файли', many: 'Змінено {count} файлів', other: 'Змінено {count} файлу' },
    operations: { merge: 'Триває злиття', rebase: 'Триває rebase', 'cherry-pick': 'Триває cherry-pick', revert: 'Триває відкат', bisect: 'Триває bisect' },
    costSplit: 'Сеанс {session} · Субагенти {subagents}', openGit: 'Відкрити панель Git', openChanges: 'Відкрити зміни',
  },
  'zh-CN': {
    context: '上下文', system: '系统', history: '历史', storedHistory: '已存储历史', memories: '记忆', conversation: '对话',
    conversationSaved: '对话（含历史与记忆文本）', tools: '工具', toolCalls: '工具调用', other: '其他',
    cache: '缓存', compactsAt: '{percent} 时压缩', compactionOff: '压缩已关闭', compactionUnknown: '压缩点不可用',
    dreamer: 'Dreamer', running: '运行中', historianIdle: 'Historian 空闲', historianRunning: 'Historian 运行中', queued: '排队 {count}',
    saved: '已保存的值', old: '旧值：上次读取失败', noResponse: '尚无回复', loading: '加载中…', unavailable: 'Magic Context 数据不可用',
    sections: { other: '{count} 个分段' }, memoryCount: { other: '{count} 条记忆' }, notes: { other: '{count} 条笔记' },
    changedFiles: { other: '已更改 {count} 个文件' },
    operations: { merge: '正在合并', rebase: '正在变基', 'cherry-pick': '正在拣选提交', revert: '正在还原', bisect: '正在二分查找' },
    costSplit: '会话 {session} · 子智能体 {subagents}', openGit: '打开 Git 面板', openChanges: '打开更改',
  },
  'zh-TW': {
    context: '脈絡', system: '系統', history: '歷史', storedHistory: '已儲存歷史', memories: '記憶', conversation: '對話',
    conversationSaved: '對話（含歷史與記憶文字）', tools: '工具', toolCalls: '工具呼叫', other: '其他',
    cache: '快取', compactsAt: '{percent} 時壓縮', compactionOff: '壓縮已關閉', compactionUnknown: '壓縮點無法取得',
    dreamer: 'Dreamer', running: '執行中', historianIdle: 'Historian 閒置', historianRunning: 'Historian 執行中', queued: '排隊 {count}',
    saved: '已儲存的值', old: '舊值：上次讀取失敗', noResponse: '尚無回覆', loading: '載入中…', unavailable: 'Magic Context 資料無法取得',
    sections: { other: '{count} 個區段' }, memoryCount: { other: '{count} 則記憶' }, notes: { other: '{count} 則筆記' },
    changedFiles: { other: '已變更 {count} 個檔案' },
    operations: { merge: '正在合併', rebase: '正在變基', 'cherry-pick': '正在揀選提交', revert: '正在還原', bisect: '正在二分搜尋' },
    costSplit: '工作階段 {session} · 子 Agent {subagents}', openGit: '開啟 Git 面板', openChanges: '開啟變更',
  },
};

export const cardText = (locale: Locale): CardCopy => copy[locale];

export const countText = (locale: Locale, kind: CountKind, count: number): string => {
  const forms = copy[locale][kind === 'memories' ? 'memoryCount' : kind];
  return (forms[new Intl.PluralRules(locale).select(count)] ?? forms.other).replace('{count}', String(count));
};
