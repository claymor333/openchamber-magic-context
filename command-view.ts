// The view of the /ctx-* command results, shared by the Work Status section and the panel.
import { parseCommandOutcomes, type CommandOutcomes } from './shared.js';

export const supportedLocales = ['en', 'es', 'fr', 'de', 'ja', 'ko', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'] as const;
export type Locale = (typeof supportedLocales)[number];

export const localeFor = (localeTag: string): Locale => {
  const normalized = localeTag.replaceAll('_', '-').toLowerCase();
  if (normalized.startsWith('zh-tw') || normalized.startsWith('zh-hant')) return 'zh-TW';
  if (normalized.startsWith('zh')) return 'zh-CN';
  if (normalized.startsWith('pt')) return 'pt-BR';
  const language = normalized.split('-')[0];
  return supportedLocales.find((supported) => supported.toLowerCase() === language) ?? 'en';
};

type Copy = {
  title: string; rebuild: string; history: string; dreamer: string; drops: string; embedded: string;
  running: string; done: string; failed: string; nothingNew: string; none: string; unavailable: string;
  sections: string; messages: string; taskCounts: string; note: string; noSession: string; noDatabase: string;
  stale: string; openDetails: string; recompRequested: string; wrapupRequested: string; embedRequested: string;
};

const copy: Record<Locale, Copy> = {
  en: {
    title: 'Command results', rebuild: 'Rebuild', history: 'History update', dreamer: 'Dreamer', drops: 'Queued drops', embedded: 'Embedded sections',
    running: 'Running', done: 'Done', failed: 'Failed', nothingNew: 'Nothing new', none: 'No run yet', unavailable: 'Unavailable',
    sections: 'sections: {count}', messages: 'messages {from}–{to}', taskCounts: 'done: {done}, failed: {failed}',
    note: 'OpenChamber cannot show the text of a /ctx-* command. These are the results that Magic Context saved.',
    noSession: 'Open a session to see its command results.', noDatabase: 'The Magic Context database is not available.',
    stale: 'Update failed. These are the last known values.', openDetails: 'Open details',
    recompRequested: 'Rebuild requested', wrapupRequested: 'Wrapup requested', embedRequested: 'Embedding requested',
  },
  es: {
    title: 'Resultados de comandos', rebuild: 'Reconstrucción', history: 'Actualización del historial', dreamer: 'Dreamer', drops: 'Descartes en cola', embedded: 'Secciones con embeddings',
    running: 'En curso', done: 'Completado', failed: 'Fallido', nothingNew: 'Nada nuevo', none: 'Sin ejecuciones', unavailable: 'No disponible',
    sections: 'secciones: {count}', messages: 'mensajes {from}–{to}', taskCounts: 'completadas: {done}, fallidas: {failed}',
    note: 'OpenChamber no puede mostrar el texto de un comando /ctx-*. Estos son los resultados que guardó Magic Context.',
    noSession: 'Abre una sesión para ver sus resultados de comandos.', noDatabase: 'La base de datos de Magic Context no está disponible.',
    stale: 'Falló la actualización. Se muestran los últimos valores conocidos.', openDetails: 'Abrir detalles',
    recompRequested: 'Reconstrucción solicitada', wrapupRequested: 'Wrapup solicitado', embedRequested: 'Embeddings solicitados',
  },
  fr: {
    title: 'Résultats des commandes', rebuild: 'Reconstruction', history: 'Mise à jour de l’historique', dreamer: 'Dreamer', drops: 'Suppressions en attente', embedded: 'Sections vectorisées',
    running: 'En cours', done: 'Terminé', failed: 'Échec', nothingNew: 'Rien de nouveau', none: 'Aucune exécution', unavailable: 'Indisponible',
    sections: 'sections : {count}', messages: 'messages {from}–{to}', taskCounts: 'réussies : {done}, échouées : {failed}',
    note: 'OpenChamber ne peut pas afficher le texte d’une commande /ctx-*. Voici les résultats enregistrés par Magic Context.',
    noSession: 'Ouvrez une session pour voir les résultats de ses commandes.', noDatabase: 'La base de données Magic Context est indisponible.',
    stale: 'Échec de l’actualisation. Dernières valeurs connues.', openDetails: 'Ouvrir les détails',
    recompRequested: 'Reconstruction demandée', wrapupRequested: 'Wrapup demandé', embedRequested: 'Vectorisation demandée',
  },
  de: {
    title: 'Befehlsergebnisse', rebuild: 'Neuaufbau', history: 'Verlaufsaktualisierung', dreamer: 'Dreamer', drops: 'Vorgemerkte Drops', embedded: 'Eingebettete Abschnitte',
    running: 'Läuft', done: 'Fertig', failed: 'Fehlgeschlagen', nothingNew: 'Nichts Neues', none: 'Noch kein Lauf', unavailable: 'Nicht verfügbar',
    sections: 'Abschnitte: {count}', messages: 'Nachrichten {from}–{to}', taskCounts: 'fertig: {done}, fehlgeschlagen: {failed}',
    note: 'OpenChamber kann den Text eines /ctx-*-Befehls nicht anzeigen. Dies sind die von Magic Context gespeicherten Ergebnisse.',
    noSession: 'Öffne eine Sitzung, um ihre Befehlsergebnisse zu sehen.', noDatabase: 'Die Magic-Context-Datenbank ist nicht verfügbar.',
    stale: 'Aktualisierung fehlgeschlagen. Letzte bekannte Werte.', openDetails: 'Details öffnen',
    recompRequested: 'Neuaufbau angefordert', wrapupRequested: 'Wrapup angefordert', embedRequested: 'Einbettung angefordert',
  },
  ja: {
    title: 'コマンドの結果', rebuild: '再構築', history: '履歴の更新', dreamer: 'Dreamer', drops: '待機中の削除', embedded: '埋め込み済みセクション',
    running: '実行中', done: '完了', failed: '失敗', nothingNew: '新しい内容なし', none: '未実行', unavailable: '利用不可',
    sections: 'セクション: {count}', messages: 'メッセージ {from}–{to}', taskCounts: '完了: {done}、失敗: {failed}',
    note: 'OpenChamber は /ctx-* コマンドの文章を表示できません。ここには Magic Context が保存した結果が表示されます。',
    noSession: 'セッションを開くとコマンドの結果が表示されます。', noDatabase: 'Magic Context のデータベースを利用できません。',
    stale: '更新に失敗しました。前回の値を表示しています。', openDetails: '詳細を開く',
    recompRequested: '再構築の要求', wrapupRequested: 'wrapup の要求', embedRequested: '埋め込みの要求',
  },
  ko: {
    title: '명령 결과', rebuild: '재구성', history: '기록 업데이트', dreamer: 'Dreamer', drops: '대기 중인 삭제', embedded: '임베딩된 섹션',
    running: '실행 중', done: '완료', failed: '실패', nothingNew: '새 항목 없음', none: '실행 기록 없음', unavailable: '사용할 수 없음',
    sections: '섹션: {count}', messages: '메시지 {from}–{to}', taskCounts: '완료: {done}, 실패: {failed}',
    note: 'OpenChamber는 /ctx-* 명령의 텍스트를 표시할 수 없습니다. 아래는 Magic Context가 저장한 결과입니다.',
    noSession: '세션을 열면 명령 결과가 표시됩니다.', noDatabase: 'Magic Context 데이터베이스를 사용할 수 없습니다.',
    stale: '업데이트에 실패했습니다. 마지막으로 확인한 값입니다.', openDetails: '세부 정보 열기',
    recompRequested: '재구성 요청', wrapupRequested: 'wrapup 요청', embedRequested: '임베딩 요청',
  },
  pl: {
    title: 'Wyniki poleceń', rebuild: 'Przebudowa', history: 'Aktualizacja historii', dreamer: 'Dreamer', drops: 'Usunięcia w kolejce', embedded: 'Osadzone sekcje',
    running: 'W toku', done: 'Gotowe', failed: 'Błąd', nothingNew: 'Nic nowego', none: 'Brak uruchomień', unavailable: 'Niedostępne',
    sections: 'sekcje: {count}', messages: 'wiadomości {from}–{to}', taskCounts: 'ukończone: {done}, nieudane: {failed}',
    note: 'OpenChamber nie może pokazać tekstu polecenia /ctx-*. To wyniki zapisane przez Magic Context.',
    noSession: 'Otwórz sesję, aby zobaczyć wyniki jej poleceń.', noDatabase: 'Baza danych Magic Context jest niedostępna.',
    stale: 'Aktualizacja nie powiodła się. Ostatnie znane wartości.', openDetails: 'Otwórz szczegóły',
    recompRequested: 'Zlecono przebudowę', wrapupRequested: 'Zlecono wrapup', embedRequested: 'Zlecono osadzanie',
  },
  'pt-BR': {
    title: 'Resultados dos comandos', rebuild: 'Reconstrução', history: 'Atualização do histórico', dreamer: 'Dreamer', drops: 'Descartes na fila', embedded: 'Seções com embeddings',
    running: 'Em andamento', done: 'Concluído', failed: 'Falhou', nothingNew: 'Nada novo', none: 'Nenhuma execução', unavailable: 'Indisponível',
    sections: 'seções: {count}', messages: 'mensagens {from}–{to}', taskCounts: 'concluídas: {done}, com falha: {failed}',
    note: 'O OpenChamber não consegue mostrar o texto de um comando /ctx-*. Estes são os resultados salvos pelo Magic Context.',
    noSession: 'Abra uma sessão para ver os resultados dos comandos.', noDatabase: 'O banco de dados do Magic Context não está disponível.',
    stale: 'Falha ao atualizar. Últimos valores conhecidos.', openDetails: 'Abrir detalhes',
    recompRequested: 'Reconstrução solicitada', wrapupRequested: 'Wrapup solicitado', embedRequested: 'Embeddings solicitados',
  },
  tr: {
    title: 'Komut sonuçları', rebuild: 'Yeniden oluşturma', history: 'Geçmiş güncellemesi', dreamer: 'Dreamer', drops: 'Sıradaki silmeler', embedded: 'Gömülü bölümler',
    running: 'Çalışıyor', done: 'Tamamlandı', failed: 'Başarısız', nothingNew: 'Yeni bir şey yok', none: 'Henüz çalışmadı', unavailable: 'Kullanılamıyor',
    sections: 'bölüm: {count}', messages: '{from}–{to} iletileri', taskCounts: 'tamamlanan: {done}, başarısız: {failed}',
    note: 'OpenChamber bir /ctx-* komutunun metnini gösteremez. Bunlar Magic Context’in kaydettiği sonuçlardır.',
    noSession: 'Komut sonuçlarını görmek için bir oturum açın.', noDatabase: 'Magic Context veritabanı kullanılamıyor.',
    stale: 'Güncelleme başarısız. Son bilinen değerler.', openDetails: 'Ayrıntıları aç',
    recompRequested: 'Yeniden oluşturma istendi', wrapupRequested: 'Wrapup istendi', embedRequested: 'Gömme istendi',
  },
  uk: {
    title: 'Результати команд', rebuild: 'Перебудова', history: 'Оновлення історії', dreamer: 'Dreamer', drops: 'Видалення в черзі', embedded: 'Вбудовані розділи',
    running: 'Триває', done: 'Готово', failed: 'Помилка', nothingNew: 'Нічого нового', none: 'Ще не запускалося', unavailable: 'Недоступно',
    sections: 'розділів: {count}', messages: 'повідомлення {from}–{to}', taskCounts: 'виконано: {done}, з помилкою: {failed}',
    note: 'OpenChamber не може показати текст команди /ctx-*. Це результати, які зберіг Magic Context.',
    noSession: 'Відкрийте сеанс, щоб побачити результати його команд.', noDatabase: 'База даних Magic Context недоступна.',
    stale: 'Не вдалося оновити. Останні відомі значення.', openDetails: 'Відкрити подробиці',
    recompRequested: 'Запитано перебудову', wrapupRequested: 'Запитано wrapup', embedRequested: 'Запитано вбудовування',
  },
  'zh-CN': {
    title: '命令结果', rebuild: '重建', history: '历史更新', dreamer: 'Dreamer', drops: '排队中的删除', embedded: '已嵌入的分段',
    running: '运行中', done: '完成', failed: '失败', nothingNew: '没有新内容', none: '尚未运行', unavailable: '不可用',
    sections: '分段：{count}', messages: '消息 {from}–{to}', taskCounts: '完成：{done}，失败：{failed}',
    note: 'OpenChamber 无法显示 /ctx-* 命令的文字。以下是 Magic Context 保存的结果。',
    noSession: '打开一个会话即可查看其命令结果。', noDatabase: 'Magic Context 数据库不可用。',
    stale: '更新失败。显示上次获取的值。', openDetails: '打开详情',
    recompRequested: '已请求重建', wrapupRequested: '已请求 wrapup', embedRequested: '已请求嵌入',
  },
  'zh-TW': {
    title: '指令結果', rebuild: '重建', history: '歷史更新', dreamer: 'Dreamer', drops: '佇列中的刪除', embedded: '已嵌入的區段',
    running: '執行中', done: '完成', failed: '失敗', nothingNew: '沒有新內容', none: '尚未執行', unavailable: '無法取得',
    sections: '區段：{count}', messages: '訊息 {from}–{to}', taskCounts: '完成：{done}，失敗：{failed}',
    note: 'OpenChamber 無法顯示 /ctx-* 指令的文字。以下是 Magic Context 儲存的結果。',
    noSession: '開啟工作階段即可查看其指令結果。', noDatabase: 'Magic Context 資料庫無法使用。',
    stale: '更新失敗。顯示上次取得的值。', openDetails: '開啟詳細資料',
    recompRequested: '已要求重建', wrapupRequested: '已要求 wrapup', embedRequested: '已要求嵌入',
  },
};

export const commandText = (locale: Locale): Copy => copy[locale];

export type CommandState = { sessionId: string | null; outcomes: CommandOutcomes | null; failed: boolean };
export type CommandLine = { label: string; value: string; tone: 'normal' | 'error' | 'muted' };
type CommandRequest = (sessionId: string) => Promise<{ status: number; body: string }>;

export const emptyCommandState = (sessionId: string | null): CommandState => ({ sessionId, outcomes: null, failed: false });

/** Reads the results of one session. A failed read keeps the last good result of that session. */
export const loadCommandState = async (previous: CommandState, sessionId: string | null, request: CommandRequest): Promise<CommandState> => {
  if (!sessionId) return emptyCommandState(null);
  const lastGood = previous.sessionId === sessionId ? previous.outcomes : null;
  const failed: CommandState = { sessionId, outcomes: lastGood, failed: true };
  try {
    const result = await request(sessionId);
    const outcomes = result.status >= 200 && result.status < 300 ? parseCommandOutcomes(result.body) : null;
    if (!outcomes || outcomes.sessionId !== sessionId) return failed;
    if (outcomes.database !== 'ready' && lastGood?.database === 'ready') return failed;
    return { sessionId, outcomes, failed: false };
  } catch {
    return failed;
  }
};

const fill = (template: string, values: Record<string, number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);

const timeText = (value: string, locale: Locale): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day: Intl.DateTimeFormatOptions = date.toDateString() === new Date().toDateString() ? {} : { month: 'short', day: 'numeric' };
  return new Intl.DateTimeFormat(locale, { ...day, hour: '2-digit', minute: '2-digit' }).format(date);
};

const runText = (status: 'success' | 'noop' | 'failed' | 'running', text: Copy): string =>
  status === 'success' ? text.done : status === 'failed' ? text.failed : status === 'running' ? text.running : text.nothingNew;

const line = (label: string, parts: (string | null)[], tone: CommandLine['tone'] = 'normal'): CommandLine =>
  ({ label, value: parts.filter(Boolean).join(' · '), tone });

export const commandLines = (state: CommandState, locale: Locale): CommandLine[] => {
  const outcomes = state.outcomes;
  if (!outcomes || outcomes.database !== 'ready') return [];
  const text = copy[locale];
  const missing = (label: string, value: string): CommandLine => ({ label, value, tone: 'muted' });
  const { recomp, history, dream, queuedDrops, embedding } = outcomes;
  const rebuild = recomp?.latest;
  const update = history?.latest;
  const dreamed = dream?.latest;
  return [
    rebuild
      ? line(text.rebuild, [
        runText(rebuild.status, text),
        fill(text.sections, { count: rebuild.sections }),
        rebuild.fromMessage === null || rebuild.toMessage === null ? null : fill(text.messages, { from: rebuild.fromMessage, to: rebuild.toMessage }),
        timeText(rebuild.at, locale),
      ], rebuild.status === 'failed' ? 'error' : 'normal')
      : missing(text.rebuild, recomp ? text.none : text.unavailable),
    update
      ? line(text.history, [
        runText(update.status, text),
        update.status === 'success' ? fill(text.sections, { count: update.sections }) : null,
        timeText(update.at, locale),
      ], update.status === 'failed' ? 'error' : 'normal')
      : missing(text.history, history ? text.none : text.unavailable),
    dreamed
      ? line(text.dreamer, [
        dreamed.tasks.join(', ') || null,
        fill(text.taskCounts, { done: dreamed.succeeded, failed: dreamed.failed }),
        timeText(dreamed.at, locale),
      ], dreamed.failed > 0 ? 'error' : 'normal')
      : missing(text.dreamer, dream ? text.none : text.unavailable),
    queuedDrops === null ? missing(text.drops, text.unavailable) : line(text.drops, [String(queuedDrops)]),
    embedding === null ? missing(text.embedded, text.unavailable) : line(text.embedded, [`${embedding.embedded} / ${embedding.sections}`]),
    // Shown only when seen: the read part of the log is bounded, so no line does not mean no request.
    ...([
      [text.recompRequested, outcomes.requests?.recomp],
      [text.wrapupRequested, outcomes.requests?.wrapup],
      [text.embedRequested, outcomes.requests?.embed],
    ] as const).flatMap(([label, at]) => at ? [line(label, [timeText(at, locale)])] : []),
  ];
};

export const commandNotice = (state: CommandState, locale: Locale): string | null => {
  const text = copy[locale];
  if (!state.sessionId) return text.noSession;
  if (state.outcomes && state.outcomes.database !== 'ready') return text.noDatabase;
  return state.failed ? text.stale : null;
};

/** The newest run, short enough for the header of a collapsed Work Status section. */
export const commandSummary = (state: CommandState, locale: Locale): string | null => {
  const outcomes = state.outcomes;
  if (!outcomes) return null;
  const text = copy[locale];
  const runs = [
    outcomes.recomp?.latest && { label: text.rebuild, result: runText(outcomes.recomp.latest.status, text), at: outcomes.recomp.latest.at },
    outcomes.history?.latest && { label: text.history, result: runText(outcomes.history.latest.status, text), at: outcomes.history.latest.at },
    outcomes.dream?.latest && { label: text.dreamer, result: outcomes.dream.latest.failed > 0 ? text.failed : text.done, at: outcomes.dream.latest.at },
  ].flatMap((run) => run ? [run] : []).sort((left, right) => right.at.localeCompare(left.at));
  const [newest] = runs;
  return newest ? `${newest.label}: ${newest.result} · ${timeText(newest.at, locale)}`.slice(0, 60) : null;
};
