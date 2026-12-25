// Text of the Projects view in the 12 OpenChamber locales.
import type { Locale } from '../command-view.js';

const en = {
  tabProjects: 'Projects', searchProjects: 'Search projects', projectCount: '{shown} of {total} projects', sessionCount: 'Sessions: {count}', memoryCount: 'Memories: {count}', lastActive: 'Active {age}', noActivity: 'No activity', noProjects: 'No projects.', noProjectMatch: 'No project matches the search.',
  loadingProjects: 'Loading projects…',
};

// Every locale has every key of `en`, or the type check fails.
export const projectsCopy: Record<Locale, typeof en> = {
  en,
  es: {
    tabProjects: 'Proyectos', searchProjects: 'Buscar proyectos', projectCount: '{shown} de {total} proyectos', sessionCount: 'Sesiones: {count}', memoryCount: 'Memorias: {count}', lastActive: 'Activo {age}', noActivity: 'Sin actividad', noProjects: 'No hay proyectos.', noProjectMatch: 'Ningún proyecto coincide con la búsqueda.',
    loadingProjects: 'Cargando proyectos…',
  },
  fr: {
    tabProjects: 'Projets', searchProjects: 'Rechercher des projets', projectCount: '{shown} sur {total} projets', sessionCount: 'Sessions : {count}', memoryCount: 'Mémoires : {count}', lastActive: 'Actif {age}', noActivity: 'Aucune activité', noProjects: 'Aucun projet.', noProjectMatch: 'Aucun projet ne correspond à la recherche.',
    loadingProjects: 'Chargement des projets…',
  },
  de: {
    tabProjects: 'Projekte', searchProjects: 'Projekte suchen', projectCount: '{shown} von {total} Projekten', sessionCount: 'Sitzungen: {count}', memoryCount: 'Erinnerungen: {count}', lastActive: 'Aktiv {age}', noActivity: 'Keine Aktivität', noProjects: 'Keine Projekte.', noProjectMatch: 'Kein Projekt passt zur Suche.',
    loadingProjects: 'Projekte werden geladen…',
  },
  ja: {
    tabProjects: 'プロジェクト', searchProjects: 'プロジェクトを検索', projectCount: '{total} 件中 {shown} 件のプロジェクト', sessionCount: 'セッション: {count}', memoryCount: 'メモリ: {count}', lastActive: '{age}に活動', noActivity: '活動なし', noProjects: 'プロジェクトはありません。', noProjectMatch: '検索に一致するプロジェクトはありません。',
    loadingProjects: 'プロジェクトを読み込み中…',
  },
  ko: {
    tabProjects: '프로젝트', searchProjects: '프로젝트 검색', projectCount: '프로젝트 {total}개 중 {shown}개', sessionCount: '세션: {count}', memoryCount: '메모리: {count}', lastActive: '{age} 활동', noActivity: '활동 없음', noProjects: '프로젝트가 없습니다.', noProjectMatch: '검색과 일치하는 프로젝트가 없습니다.',
    loadingProjects: '프로젝트를 불러오는 중…',
  },
  pl: {
    tabProjects: 'Projekty', searchProjects: 'Szukaj projektów', projectCount: 'Projekty: {shown} z {total}', sessionCount: 'Sesje: {count}', memoryCount: 'Wspomnienia: {count}', lastActive: 'Aktywność {age}', noActivity: 'Brak aktywności', noProjects: 'Brak projektów.', noProjectMatch: 'Żaden projekt nie pasuje do wyszukiwania.',
    loadingProjects: 'Wczytywanie projektów…',
  },
  'pt-BR': {
    tabProjects: 'Projetos', searchProjects: 'Buscar projetos', projectCount: '{shown} de {total} projetos', sessionCount: 'Sessões: {count}', memoryCount: 'Memórias: {count}', lastActive: 'Ativo {age}', noActivity: 'Sem atividade', noProjects: 'Nenhum projeto.', noProjectMatch: 'Nenhum projeto corresponde à busca.',
    loadingProjects: 'Carregando projetos…',
  },
  tr: {
    tabProjects: 'Projeler', searchProjects: 'Proje ara', projectCount: '{total} projeden {shown} tanesi', sessionCount: 'Oturumlar: {count}', memoryCount: 'Anılar: {count}', lastActive: 'Son etkinlik {age}', noActivity: 'Etkinlik yok', noProjects: 'Proje yok.', noProjectMatch: 'Aramayla eşleşen proje yok.',
    loadingProjects: 'Projeler yükleniyor…',
  },
  uk: {
    tabProjects: 'Проєкти', searchProjects: 'Пошук проєктів', projectCount: 'Проєкти: {shown} з {total}', sessionCount: 'Сеанси: {count}', memoryCount: 'Спогади: {count}', lastActive: 'Активність {age}', noActivity: 'Немає активності', noProjects: 'Проєктів немає.', noProjectMatch: 'Жоден проєкт не відповідає пошуку.',
    loadingProjects: 'Завантаження проєктів…',
  },
  'zh-CN': {
    tabProjects: '项目', searchProjects: '搜索项目', projectCount: '{shown} / {total} 个项目', sessionCount: '会话：{count}', memoryCount: '记忆：{count}', lastActive: '{age}活跃', noActivity: '无活动', noProjects: '没有项目。', noProjectMatch: '没有匹配搜索的项目。',
    loadingProjects: '正在加载项目…',
  },
  'zh-TW': {
    tabProjects: '專案', searchProjects: '搜尋專案', projectCount: '{shown} / {total} 個專案', sessionCount: '工作階段：{count}', memoryCount: '記憶：{count}', lastActive: '{age}活動', noActivity: '無活動', noProjects: '沒有專案。', noProjectMatch: '沒有符合搜尋的專案。',
    loadingProjects: '專案載入中…',
  },
};
