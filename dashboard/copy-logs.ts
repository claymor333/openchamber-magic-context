// Text of the Logs view in the 12 OpenChamber locales.
import type { Locale } from '../command-view.js';

const en = {
  tabLogs: 'Logs', searchLogs: 'Search logs', allSessions: 'All sessions', allComponents: 'All components', noLogEntries: 'No log entries.', logSkipped: 'Some log entries in between were not read.', logShown: 'Entries: {count} of {total}', logEntryCut: 'cut',
};

// Every locale has every key of `en`, or the type check fails.
export const logsCopy: Record<Locale, typeof en> = {
  en,
  es: {
    tabLogs: 'Registros', searchLogs: 'Buscar en los registros', allSessions: 'Todas las sesiones', allComponents: 'Todos los componentes', noLogEntries: 'No hay entradas en el registro.', logSkipped: 'No se leyeron algunas entradas intermedias.', logShown: 'Entradas: {count} de {total}', logEntryCut: 'recortada',
  },
  fr: {
    tabLogs: 'Journaux', searchLogs: 'Rechercher dans les journaux', allSessions: 'Toutes les sessions', allComponents: 'Tous les composants', noLogEntries: 'Aucune entrée dans le journal.', logSkipped: 'Certaines entrées intermédiaires n’ont pas été lues.', logShown: 'Entrées : {count} sur {total}', logEntryCut: 'tronquée',
  },
  de: {
    tabLogs: 'Protokolle', searchLogs: 'Protokolle durchsuchen', allSessions: 'Alle Sitzungen', allComponents: 'Alle Komponenten', noLogEntries: 'Keine Protokolleinträge.', logSkipped: 'Einige Einträge dazwischen wurden nicht gelesen.', logShown: 'Einträge: {count} von {total}', logEntryCut: 'gekürzt',
  },
  ja: {
    tabLogs: 'ログ', searchLogs: 'ログを検索', allSessions: 'すべてのセッション', allComponents: 'すべてのコンポーネント', noLogEntries: 'ログの項目はありません。', logSkipped: '途中の一部の項目は読み取られていません。', logShown: '項目: {total} 件中 {count} 件', logEntryCut: '切り詰め',
  },
  ko: {
    tabLogs: '로그', searchLogs: '로그 검색', allSessions: '모든 세션', allComponents: '모든 구성 요소', noLogEntries: '로그 항목이 없습니다.', logSkipped: '중간의 일부 항목은 읽지 않았습니다.', logShown: '항목: {total}개 중 {count}개', logEntryCut: '잘림',
  },
  pl: {
    tabLogs: 'Dzienniki', searchLogs: 'Szukaj w dziennikach', allSessions: 'Wszystkie sesje', allComponents: 'Wszystkie komponenty', noLogEntries: 'Brak wpisów w dzienniku.', logSkipped: 'Części wpisów pomiędzy nie odczytano.', logShown: 'Wpisy: {count} z {total}', logEntryCut: 'przycięty',
  },
  'pt-BR': {
    tabLogs: 'Logs', searchLogs: 'Pesquisar nos logs', allSessions: 'Todas as sessões', allComponents: 'Todos os componentes', noLogEntries: 'Nenhuma entrada no log.', logSkipped: 'Algumas entradas intermediárias não foram lidas.', logShown: 'Entradas: {count} de {total}', logEntryCut: 'cortada',
  },
  tr: {
    tabLogs: 'Günlükler', searchLogs: 'Günlüklerde ara', allSessions: 'Tüm oturumlar', allComponents: 'Tüm bileşenler', noLogEntries: 'Günlük girdisi yok.', logSkipped: 'Aradaki bazı girdiler okunmadı.', logShown: 'Girdiler: {total} içinde {count}', logEntryCut: 'kesildi',
  },
  uk: {
    tabLogs: 'Журнали', searchLogs: 'Пошук у журналах', allSessions: 'Усі сесії', allComponents: 'Усі компоненти', noLogEntries: 'У журналі немає записів.', logSkipped: 'Частину записів між читаннями не прочитано.', logShown: 'Записи: {count} з {total}', logEntryCut: 'обрізано',
  },
  'zh-CN': {
    tabLogs: '日志', searchLogs: '搜索日志', allSessions: '所有会话', allComponents: '所有组件', noLogEntries: '没有日志条目。', logSkipped: '中间的部分条目未读取。', logShown: '条目：{total} 条中的 {count} 条', logEntryCut: '已截断',
  },
  'zh-TW': {
    tabLogs: '記錄', searchLogs: '搜尋記錄', allSessions: '所有工作階段', allComponents: '所有元件', noLogEntries: '沒有記錄項目。', logSkipped: '中間的部分項目未讀取。', logShown: '項目：{total} 筆中的 {count} 筆', logEntryCut: '已截斷',
  },
};
