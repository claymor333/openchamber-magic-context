// The view of the replies of the /ctx-* commands, shared by the Work Status section and the panel.
// A reply is text from Magic Context: it goes into the page as text only, never as HTML.
import { cardText, countText } from './card-copy.js';
import { timeText, type Locale } from './command-view.js';
import type { CardModel } from './context-card.js';
import { parseCommandReplies, type CommandReplies, type CommandReply } from './shared.js';

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

type ReplyCopy = {
  title: string; seen: string; cardShows: string; confirm: string; more: string; cut: string; showAll: string; showLess: string; older: Forms;
  empty: string; noChannel: string; readFailed: string; unchecked: string; unavailable: string;
};

const copy: Record<Locale, ReplyCopy> = {
  en: {
    title: 'Command replies', seen: 'seen {time}', cardShows: 'The card shows the current values.',
    confirm: 'The rebuild did not start. Confirm it in the terminal app, or close that app and send /ctx-recomp again.', more: 'Continues in Open details', cut: 'The text is cut here.', showAll: 'Show all', showLess: 'Show less', older: { one: '{count} older reply', other: '{count} older replies' },
    empty: 'No command reply seen in this session yet.',
    noChannel: 'The reply text is not available: Magic Context has no channel here. It opens one only when OpenCode runs under Bun.',
    readFailed: 'The reply text could not be read from Magic Context.', unchecked: 'Command replies could not be checked here.', unavailable: 'The current values are not available.',
  },
  es: {
    title: 'Respuestas de comandos', seen: 'visto {time}', cardShows: 'La tarjeta muestra los valores actuales.',
    confirm: 'La reconstrucción no se inició. Confírmala en la aplicación de terminal, o cierra esa aplicación y envía /ctx-recomp otra vez.', more: 'Continúa en Abrir detalles', cut: 'El texto se corta aquí.', showAll: 'Mostrar todo', showLess: 'Mostrar menos', older: { one: '{count} respuesta anterior', other: '{count} respuestas anteriores' },
    empty: 'Todavía no se ha visto ninguna respuesta de comando en esta sesión.',
    noChannel: 'El texto de la respuesta no está disponible: Magic Context no tiene canal aquí. Solo lo abre cuando OpenCode se ejecuta con Bun.',
    readFailed: 'No se pudo leer el texto de la respuesta de Magic Context.', unchecked: 'No se pudo comprobar aquí si hay respuestas de comandos.', unavailable: 'Los valores actuales no están disponibles.',
  },
  fr: {
    title: 'Réponses des commandes', seen: 'vu {time}', cardShows: 'La carte montre les valeurs actuelles.',
    confirm: 'La reconstruction n’a pas démarré. Confirmez-la dans l’application de terminal, ou fermez cette application et renvoyez /ctx-recomp.', more: 'La suite est dans Ouvrir les détails', cut: 'Le texte est coupé ici.', showAll: 'Tout afficher', showLess: 'Réduire', older: { one: '{count} réponse plus ancienne', other: '{count} réponses plus anciennes' },
    empty: 'Aucune réponse de commande vue dans cette session.',
    noChannel: 'Le texte de la réponse n’est pas disponible : Magic Context n’a pas de canal ici. Il n’en ouvre un que si OpenCode s’exécute avec Bun.',
    readFailed: 'Impossible de lire le texte de la réponse de Magic Context.', unchecked: 'Impossible de vérifier ici les réponses des commandes.', unavailable: 'Les valeurs actuelles sont indisponibles.',
  },
  de: {
    title: 'Befehlsantworten', seen: 'gesehen {time}', cardShows: 'Die Karte zeigt die aktuellen Werte.',
    confirm: 'Der Neuaufbau wurde nicht gestartet. Bestätige ihn in der Terminal-App oder schließe diese App und sende /ctx-recomp erneut.', more: 'Weiter unter Details öffnen', cut: 'Der Text ist hier abgeschnitten.', showAll: 'Alles zeigen', showLess: 'Weniger zeigen', older: { one: '{count} ältere Antwort', other: '{count} ältere Antworten' },
    empty: 'In dieser Sitzung wurde noch keine Befehlsantwort gesehen.',
    noChannel: 'Der Antworttext ist nicht verfügbar: Magic Context hat hier keinen Kanal. Es öffnet ihn nur, wenn OpenCode unter Bun läuft.',
    readFailed: 'Der Antworttext konnte nicht von Magic Context gelesen werden.', unchecked: 'Befehlsantworten konnten hier nicht geprüft werden.', unavailable: 'Die aktuellen Werte sind nicht verfügbar.',
  },
  ja: {
    title: 'コマンドの応答', seen: '{time} に確認', cardShows: '現在の値はカードに表示されています。',
    confirm: '再構築は開始されていません。ターミナルアプリで確認するか、そのアプリを閉じて /ctx-recomp をもう一度送信してください。', more: '続きは「詳細を開く」で表示', cut: '本文はここで切れています。', showAll: 'すべて表示', showLess: '折りたたむ', older: { other: '以前の応答 {count} 件' },
    empty: 'このセッションのコマンド応答はまだ確認されていません。',
    noChannel: '応答の本文は利用できません。ここには Magic Context のチャネルがありません。OpenCode が Bun で動作している場合にのみ開かれます。',
    readFailed: 'Magic Context から応答の本文を読み取れませんでした。', unchecked: 'ここではコマンドの応答を確認できませんでした。', unavailable: '現在の値は利用できません。',
  },
  ko: {
    title: '명령 응답', seen: '{time} 확인', cardShows: '현재 값은 카드에 표시됩니다.',
    confirm: '재구성이 시작되지 않았습니다. 터미널 앱에서 확인하거나, 그 앱을 닫고 /ctx-recomp를 다시 보내세요.', more: '나머지는 세부 정보 열기에서 확인', cut: '텍스트가 여기에서 잘렸습니다.', showAll: '모두 표시', showLess: '접기', older: { other: '이전 응답 {count}개' },
    empty: '이 세션에서 확인된 명령 응답이 아직 없습니다.',
    noChannel: '응답 텍스트를 사용할 수 없습니다. 여기에는 Magic Context 채널이 없습니다. OpenCode가 Bun에서 실행될 때만 열립니다.',
    readFailed: 'Magic Context에서 응답 텍스트를 읽지 못했습니다.', unchecked: '여기에서 명령 응답을 확인하지 못했습니다.', unavailable: '현재 값을 사용할 수 없습니다.',
  },
  pl: {
    title: 'Odpowiedzi poleceń', seen: 'zauważono {time}', cardShows: 'Karta pokazuje bieżące wartości.',
    confirm: 'Przebudowa nie ruszyła. Potwierdź ją w aplikacji terminalowej albo zamknij tę aplikację i wyślij /ctx-recomp ponownie.', more: 'Dalszy ciąg w Otwórz szczegóły', cut: 'Tekst jest tu ucięty.', showAll: 'Pokaż całość', showLess: 'Zwiń', older: { one: '{count} starsza odpowiedź', few: '{count} starsze odpowiedzi', many: '{count} starszych odpowiedzi', other: '{count} starszej odpowiedzi' },
    empty: 'W tej sesji nie widziano jeszcze odpowiedzi polecenia.',
    noChannel: 'Tekst odpowiedzi jest niedostępny: Magic Context nie ma tu kanału. Otwiera go tylko, gdy OpenCode działa pod Bun.',
    readFailed: 'Nie udało się odczytać tekstu odpowiedzi z Magic Context.', unchecked: 'Nie udało się tu sprawdzić odpowiedzi poleceń.', unavailable: 'Bieżące wartości są niedostępne.',
  },
  'pt-BR': {
    title: 'Respostas dos comandos', seen: 'visto {time}', cardShows: 'O cartão mostra os valores atuais.',
    confirm: 'A reconstrução não começou. Confirme no aplicativo de terminal, ou feche esse aplicativo e envie /ctx-recomp novamente.', more: 'Continua em Abrir detalhes', cut: 'O texto é cortado aqui.', showAll: 'Mostrar tudo', showLess: 'Mostrar menos', older: { one: '{count} resposta anterior', other: '{count} respostas anteriores' },
    empty: 'Nenhuma resposta de comando vista nesta sessão ainda.',
    noChannel: 'O texto da resposta não está disponível: o Magic Context não tem canal aqui. Ele só o abre quando o OpenCode roda no Bun.',
    readFailed: 'Não foi possível ler o texto da resposta do Magic Context.', unchecked: 'Não foi possível verificar aqui as respostas dos comandos.', unavailable: 'Os valores atuais não estão disponíveis.',
  },
  tr: {
    title: 'Komut yanıtları', seen: '{time} görüldü', cardShows: 'Güncel değerler kartta gösteriliyor.',
    confirm: 'Yeniden oluşturma başlamadı. Terminal uygulamasında onaylayın ya da o uygulamayı kapatıp /ctx-recomp komutunu tekrar gönderin.', more: 'Devamı Ayrıntıları aç bölümünde', cut: 'Metin burada kesildi.', showAll: 'Tümünü göster', showLess: 'Daha az göster', older: { other: '{count} eski yanıt' },
    empty: 'Bu oturumda henüz bir komut yanıtı görülmedi.',
    noChannel: 'Yanıt metni kullanılamıyor: Magic Context’in burada kanalı yok. Kanalı yalnızca OpenCode Bun ile çalışırken açar.',
    readFailed: 'Yanıt metni Magic Context’ten okunamadı.', unchecked: 'Komut yanıtları burada denetlenemedi.', unavailable: 'Güncel değerler kullanılamıyor.',
  },
  uk: {
    title: 'Відповіді команд', seen: 'помічено {time}', cardShows: 'Поточні значення показано на картці.',
    confirm: 'Перебудову не запущено. Підтвердьте її в термінальному застосунку або закрийте його й надішліть /ctx-recomp ще раз.', more: 'Далі — у «Відкрити подробиці»', cut: 'Текст тут обрізано.', showAll: 'Показати все', showLess: 'Згорнути', older: { one: '{count} попередня відповідь', few: '{count} попередні відповіді', many: '{count} попередніх відповідей', other: '{count} попередньої відповіді' },
    empty: 'У цьому сеансі ще не було відповідей на команди.',
    noChannel: 'Текст відповіді недоступний: Magic Context не має тут каналу. Він відкриває його, лише коли OpenCode працює під Bun.',
    readFailed: 'Не вдалося прочитати текст відповіді з Magic Context.', unchecked: 'Не вдалося перевірити тут відповіді на команди.', unavailable: 'Поточні значення недоступні.',
  },
  'zh-CN': {
    title: '命令回复', seen: '发现于 {time}', cardShows: '当前数值显示在卡片中。',
    confirm: '重建未开始。请在终端应用中确认，或关闭该应用后再次发送 /ctx-recomp。', more: '其余内容见“打开详情”', cut: '文字在此处被截断。', showAll: '展开全部', showLess: '收起', older: { other: '{count} 条更早的回复' },
    empty: '此会话中尚未发现命令回复。',
    noChannel: '无法获取回复文字：此处没有 Magic Context 通道。仅当 OpenCode 在 Bun 下运行时才会开启。',
    readFailed: '无法从 Magic Context 读取回复文字。', unchecked: '无法在此处检查命令回复。', unavailable: '当前数值不可用。',
  },
  'zh-TW': {
    title: '指令回覆', seen: '發現於 {time}', cardShows: '目前數值顯示在卡片中。',
    confirm: '重建尚未開始。請在終端機應用程式中確認，或關閉該應用程式後再次傳送 /ctx-recomp。', more: '其餘內容見「開啟詳細資料」', cut: '文字在此處被截斷。', showAll: '顯示全部', showLess: '收合', older: { other: '{count} 則較早的回覆' },
    empty: '此工作階段尚未發現指令回覆。',
    noChannel: '無法取得回覆文字：此處沒有 Magic Context 通道。僅當 OpenCode 在 Bun 下執行時才會開啟。',
    readFailed: '無法從 Magic Context 讀取回覆文字。', unchecked: '無法在此檢查指令回覆。', unavailable: '目前無法取得數值。',
  },
};

export const replyText = (locale: Locale): ReplyCopy => copy[locale];

type ReplyRequest = (sessionId: string) => Promise<{ status: number; body: string }>;

/** Reads the replies of one session. A failed read removes no reply that was shown. */
export const loadReplies = async (previous: CommandReplies | null, sessionId: string | null, request: ReplyRequest): Promise<CommandReplies | null> => {
  if (!sessionId) return null;
  const lastGood: CommandReplies = previous?.sessionId === sessionId ? previous : { schemaVersion: 1, sessionId, channel: 'error', replies: [] };
  try {
    const result = await request(sessionId);
    const next = result.status >= 200 && result.status < 300 ? parseCommandReplies(result.body) : null;
    if (!next || next.sessionId !== sessionId) return lastGood;
    return next.channel !== 'ready' && !next.replies.length ? { ...next, replies: lastGood.replies } : next;
  } catch {
    return lastGood;
  }
};

/**
 * The lines of a reply. A Markdown heading loses its `#` marks and stays a heading. A first heading that
 * only names the command is left out, because the reply stands under that name already.
 */
export const replyLines = (text: string, command: CommandReply['command'] = null): Array<{ text: string; heading: boolean }> => {
  const lines = text.split(/\r?\n/).map((line) => {
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    return heading ? { text: heading[1]!, heading: true } : { text: line, heading: false };
  });
  if (command && lines[0]?.heading && lines[0].text.trim() === `/ctx-${command}`) {
    lines.shift();
    while (lines.length && !lines[0]!.text.trim()) lines.shift();
  }
  return lines;
};

/** What /ctx-status asks for, from the snapshot that the page already has. */
export const currentValues = (card: CardModel | null, locale: Locale): string[] => {
  if (!card) return [replyText(locale).unavailable];
  const text = cardText(locale);
  const compact = new Intl.NumberFormat(locale, { notation: 'compact' });
  const percent = (value: number): string => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value / 100);
  const counted = (kind: 'sections' | 'memories' | 'notes', count: number | null): string => count === null ? '—' : countText(locale, kind, count);
  return [
    `${text.context}: ${card.percent === null ? '—' : percent(card.percent)} · ${card.tokens === null ? '—' : compact.format(card.tokens)}`,
    card.compactsAt !== null ? text.compactsAt.replace('{percent}', percent(card.compactsAt)) : card.compactionOff ? text.compactionOff : text.compactionUnknown,
    `${text.history}: ${counted('sections', card.sections)} · ${card.queued === null ? '—' : text.queued.replace('{count}', String(card.queued))}`,
    `${counted('memories', card.memories)} · ${counted('notes', card.notes)}`,
  ];
};

const node = (className: string, text = '', ...children: Node[]): HTMLElement => {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  element.append(...children);
  return element;
};

const commandName = (reply: CommandReply): string => reply.command ? `/ctx-${reply.command}` : 'Magic Context';

const header = (reply: CommandReply, locale: Locale): HTMLElement => node('mc-reply-head', '',
  node(`mc-reply-name${reply.failed ? ' mc-reply-failed' : ''}`, commandName(reply)),
  node('mc-reply-seen', replyText(locale).seen.replace('{time}', timeText(reply.seenAt, locale))));

export const olderText = (locale: Locale, count: number): string => {
  const forms = replyText(locale).older;
  return (forms[new Intl.PluralRules(locale).select(count)] ?? forms.other).replace('{count}', String(count));
};

/** The texts that a command itself does not send: the status values and the recomp confirmation. */
const ownText = (reply: CommandReply, locale: Locale): string | null =>
  reply.kind === 'status' ? replyText(locale).cardShows : reply.kind === 'confirm' ? replyText(locale).confirm : null;

/** Work Status shows this many lines of a reply; the style clamps the text to them. */
export const SHOWN_LINES = 4;

/** The newest reply for Work Status. `text` is the clamped part, and `more` says that it goes on. */
export const newestReply = (reply: CommandReply, locale: Locale): { element: HTMLElement; text: HTMLElement; more: HTMLElement } => {
  const lines = replyLines(reply.text, reply.command).map((line) => line.text).filter((line) => line.trim());
  const text = node('mc-reply-text', ownText(reply, locale) ?? lines.join('\n'));
  const more = node('mc-reply-more', replyText(locale).more);
  more.hidden = !reply.truncated && lines.length <= SHOWN_LINES;
  return { element: node('mc-reply', '', header(reply, locale), text, more), text, more };
};

/** The panel shows this many lines of the newest reply, and one of each older reply; the style clamps them. */
const PANEL_LINES = 6;

/**
 * One reply of the panel. A reply that is longer than its limit shows only its first lines, with a button
 * that shows all of it and hides it again; `open` holds the replies that the user opened.
 */
const foldedReply = (reply: CommandReply, lines: Array<{ text: string; heading: boolean }>, older: boolean, open: Set<string>, locale: Locale): { element: HTMLElement; measure: () => void } => {
  const text = replyText(locale);
  const filled = lines.map((line) => line.text).filter((line) => line.trim());
  const preview = node('mc-reply-preview', filled.join('\n'));
  const body = node('mc-reply-body', '', ...lines.map((line) => node(line.heading ? 'mc-reply-heading' : 'mc-reply-line', line.text)),
    ...(reply.truncated ? [node('mc-muted', text.cut)] : []));
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'mc-reply-toggle';
  toggle.setAttribute('data-reply-toggle', reply.id);
  let cut = false;
  const apply = (): void => {
    const shown = !cut || open.has(reply.id);
    body.hidden = !shown;
    preview.hidden = shown;
    toggle.hidden = !cut;
    toggle.textContent = open.has(reply.id) ? text.showLess : text.showAll;
    // Every reply has such a button: a screen reader hears which one this is.
    toggle.setAttribute('aria-label', `${toggle.textContent}: ${commandName(reply)}`);
    toggle.setAttribute('aria-expanded', String(open.has(reply.id)));
  };
  // Lines that wrap count too, which only the page knows, once the reply is in it.
  const measure = (): void => {
    preview.hidden = false;
    cut = filled.length > (older ? 1 : PANEL_LINES) || preview.scrollHeight > preview.clientHeight + 1;
    apply();
  };
  toggle.addEventListener('click', () => {
    if (!open.delete(reply.id)) open.add(reply.id);
    apply();
  });
  measure();
  const element = node(`mc-reply${older ? ' mc-reply-older' : ''}`, '', header(reply, locale), preview, body, toggle);
  element.setAttribute('data-reply', reply.id);
  return { element, measure };
};

/**
 * The older replies behind one button, so that the newest reply leaves room for the rest of the panel. `open`
 * holds the sessions where the user opened them. `measure` is for the replies in it, which have no size while
 * they are hidden.
 */
const olderReplies = (folds: Array<{ element: HTMLElement; measure: () => void }>, sessionId: string, open: Set<string>, locale: Locale): HTMLElement[] => {
  if (!folds.length) return [];
  const list = node('mc-older-list', '', ...folds.map((fold) => fold.element));
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'mc-older-toggle';
  // As the buttons of the replies, so that a redraw gives it the focus back.
  toggle.setAttribute('data-reply-toggle', 'older');
  toggle.textContent = olderText(locale, folds.length);
  const apply = (): void => {
    list.hidden = !open.has(sessionId);
    toggle.setAttribute('aria-expanded', String(open.has(sessionId)));
  };
  toggle.addEventListener('click', () => {
    if (!open.delete(sessionId)) open.add(sessionId);
    apply();
    for (const fold of folds) fold.measure();
  });
  apply();
  return [toggle, list];
};

/** Every reply for the panel, newest first. `measure` is for when they are in the page, or its width changed. */
export const replyList = (replies: CommandReplies, card: CardModel | null, locale: Locale, open: Set<string> = new Set(), olderOpen: Set<string> = new Set()): { elements: HTMLElement[]; measure: () => void } => {
  const text = replyText(locale);
  const notice = replies.channel === 'none' ? text.noChannel : replies.channel === 'error' ? text.readFailed
    : replies.channel === 'unchecked' ? text.unchecked : replies.replies.length ? '' : text.empty;
  const folds = replies.replies.map((reply, index) => {
    const lines = reply.kind === 'status' ? currentValues(card, locale).map((line) => ({ text: line, heading: false }))
      : reply.kind === 'confirm' ? [{ text: text.confirm, heading: false }] : replyLines(reply.text, reply.command);
    return foldedReply(reply, lines, index > 0, open, locale);
  });
  return {
    elements: [...(notice ? [node('mc-muted', notice)] : []), ...folds.slice(0, 1).map((fold) => fold.element), ...olderReplies(folds.slice(1), replies.sessionId, olderOpen, locale)],
    measure: () => { for (const fold of folds) fold.measure(); },
  };
};
