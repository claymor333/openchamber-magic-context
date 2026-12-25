// Text of the Logs view in the 12 OpenChamber locales.
import type { Locale } from '../command-view.js';

const en = {
  tabLogs: 'Logs', searchLogs: 'Search logs...', allSessions: 'All sessions', allComponents: 'All components', noLogEntries: 'No log entries found', logLoading: 'Loading logs...', logFiles: 'Log files:', logSkipped: 'Some log entries in between were not read.', logShown: '{count} of {total} entries', logFileOne: '{count} log file', logFileMany: '{count} log files', logEntryCut: 'cut',
};

// Every locale has every key of `en`, or the type check fails.
export const logsCopy: Record<Locale, typeof en> = {
  en,
  es: {
    tabLogs: 'Registros', searchLogs: 'Buscar en los registros...', allSessions: 'Todas las sesiones', allComponents: 'Todos los componentes', noLogEntries: 'No hay entradas de registro', logLoading: 'Cargando registros...', logFiles: 'Archivos de registro:', logSkipped: 'No se leyeron algunas entradas intermedias.', logShown: '{count} de {total} entradas', logFileOne: '{count} archivo de registro', logFileMany: '{count} archivos de registro', logEntryCut: 'recortada',
  },
  fr: {
    tabLogs: 'Journaux', searchLogs: 'Rechercher dans les journaux...', allSessions: 'Toutes les sessions', allComponents: 'Tous les composants', noLogEntries: 'Aucune entrée de journal', logLoading: 'Chargement des journaux...', logFiles: 'Fichiers journaux :', logSkipped: 'Certaines entrées intermédiaires n’ont pas été lues.', logShown: '{count} sur {total} entrées', logFileOne: '{count} fichier journal', logFileMany: '{count} fichiers journaux', logEntryCut: 'tronquée',
  },
  de: {
    tabLogs: 'Protokolle', searchLogs: 'Logs durchsuchen...', allSessions: 'Alle Sitzungen', allComponents: 'Alle Komponenten', noLogEntries: 'Keine Log-Einträge gefunden', logLoading: 'Logs werden geladen...', logFiles: 'Log-Dateien:', logSkipped: 'Einige Einträge dazwischen wurden nicht gelesen.', logShown: '{count} von {total} Einträgen', logFileOne: '{count} Protokolldatei', logFileMany: '{count} Protokolldateien', logEntryCut: 'gekürzt',
  },
  ja: {
    tabLogs: 'ログ', searchLogs: 'ログを検索...', allSessions: 'すべてのセッション', allComponents: 'すべてのコンポーネント', noLogEntries: 'ログの項目がありません', logLoading: 'ログを読み込み中...', logFiles: 'ログファイル:', logSkipped: '途中の一部の項目は読み取られていません。', logShown: '{total} 件中 {count} 件', logFileOne: 'ログファイル {count} 件', logFileMany: 'ログファイル {count} 件', logEntryCut: '切り詰め',
  },
  ko: {
    tabLogs: '로그', searchLogs: '로그 검색...', allSessions: '모든 세션', allComponents: '모든 구성 요소', noLogEntries: '로그 항목이 없습니다', logLoading: '로그를 불러오는 중...', logFiles: '로그 파일:', logSkipped: '중간의 일부 항목은 읽지 않았습니다.', logShown: '항목 {total}개 중 {count}개', logFileOne: '로그 파일 {count}개', logFileMany: '로그 파일 {count}개', logEntryCut: '잘림',
  },
  pl: {
    tabLogs: 'Dzienniki', searchLogs: 'Szukaj w logach...', allSessions: 'Wszystkie sesje', allComponents: 'Wszystkie komponenty', noLogEntries: 'Nie znaleziono wpisów w logu', logLoading: 'Wczytywanie logów...', logFiles: 'Pliki logów:', logSkipped: 'Części wpisów pomiędzy nie odczytano.', logShown: 'Wpisy: {count} z {total}', logFileOne: 'Pliki dziennika: {count}', logFileMany: 'Pliki dziennika: {count}', logEntryCut: 'przycięty',
  },
  'pt-BR': {
    tabLogs: 'Logs', searchLogs: 'Pesquisar nos logs...', allSessions: 'Todas as sessões', allComponents: 'Todos os componentes', noLogEntries: 'Nenhuma entrada de log encontrada', logLoading: 'Carregando logs...', logFiles: 'Arquivos de log:', logSkipped: 'Algumas entradas intermediárias não foram lidas.', logShown: '{count} de {total} entradas', logFileOne: '{count} arquivo de log', logFileMany: '{count} arquivos de log', logEntryCut: 'cortada',
  },
  tr: {
    tabLogs: 'Günlükler', searchLogs: 'Günlüklerde ara...', allSessions: 'Tüm oturumlar', allComponents: 'Tüm bileşenler', noLogEntries: 'Günlük kaydı bulunamadı', logLoading: 'Günlükler yükleniyor...', logFiles: 'Günlük dosyaları:', logSkipped: 'Aradaki bazı girdiler okunmadı.', logShown: '{total} kayıttan {count} tanesi', logFileOne: '{count} günlük dosyası', logFileMany: '{count} günlük dosyası', logEntryCut: 'kesildi',
  },
  uk: {
    tabLogs: 'Журнали', searchLogs: 'Пошук у журналах...', allSessions: 'Усі сесії', allComponents: 'Усі компоненти', noLogEntries: 'Записів журналу не знайдено', logLoading: 'Завантаження журналів...', logFiles: 'Файли журналів:', logSkipped: 'Частину записів між читаннями не прочитано.', logShown: 'Записи: {count} з {total}', logFileOne: 'Файли журналу: {count}', logFileMany: 'Файли журналу: {count}', logEntryCut: 'обрізано',
  },
  'zh-CN': {
    tabLogs: '日志', searchLogs: '搜索日志...', allSessions: '所有会话', allComponents: '所有组件', noLogEntries: '未找到日志条目', logLoading: '正在加载日志...', logFiles: '日志文件：', logSkipped: '中间的部分条目未读取。', logShown: '显示 {count} / {total} 条', logFileOne: '{count} 个日志文件', logFileMany: '{count} 个日志文件', logEntryCut: '已截断',
  },
  'zh-TW': {
    tabLogs: '記錄', searchLogs: '搜尋記錄...', allSessions: '所有工作階段', allComponents: '所有元件', noLogEntries: '找不到記錄項目', logLoading: '正在載入記錄...', logFiles: '記錄檔：', logSkipped: '中間的部分項目未讀取。', logShown: '顯示 {count} / {total} 筆', logFileOne: '{count} 個記錄檔', logFileMany: '{count} 個記錄檔', logEntryCut: '已截斷',
  },
};
