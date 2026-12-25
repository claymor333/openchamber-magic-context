// Text of the Workspaces view in the 12 OpenChamber locales.
import type { Locale } from '../command-view.js';

const en = {
  tabWorkspaces: 'Workspaces', wsName: 'Workspace name', wsSharedCategories: 'Shared categories', wsShared: 'shared', wsNotShared: 'not shared', wsProjectRules: 'Project rules', wsArchitecture: 'Architecture', wsConstraints: 'Constraints', wsConfigValues: 'Config values', wsNaming: 'Naming', wsMembers: 'Members', wsMemories: '{count} memories', wsNone: 'No workspaces yet — create one in the Magic Context dashboard to pool memories across projects.', wsNotReady: 'Update the Magic Context plugin and start a session to enable workspaces.', wsLoading: 'Loading workspaces...', wsCut: 'Not all workspaces and members are shown.',
};

// Every locale has every key of `en`, or the type check fails.
export const workspacesCopy: Record<Locale, typeof en> = {
  en,
  es: {
    tabWorkspaces: 'Espacios de trabajo', wsName: 'Nombre del espacio de trabajo', wsSharedCategories: 'Categorías compartidas', wsShared: 'compartida', wsNotShared: 'no compartida', wsProjectRules: 'Reglas del proyecto', wsArchitecture: 'Arquitectura', wsConstraints: 'Restricciones', wsConfigValues: 'Valores de configuración', wsNaming: 'Nomenclatura', wsMembers: 'Miembros', wsMemories: '{count} recuerdos', wsNone: 'Aún no hay espacios de trabajo: crea uno en el panel de Magic Context para compartir recuerdos entre proyectos.', wsNotReady: 'Actualiza el complemento Magic Context e inicia una sesión para activar los espacios de trabajo.', wsLoading: 'Cargando espacios de trabajo...', wsCut: 'No se muestran todos los espacios de trabajo ni todos los miembros.',
  },
  fr: {
    tabWorkspaces: 'Espaces de travail', wsName: 'Nom de l’espace de travail', wsSharedCategories: 'Catégories partagées', wsShared: 'partagée', wsNotShared: 'non partagée', wsProjectRules: 'Règles du projet', wsArchitecture: 'Architecture', wsConstraints: 'Contraintes', wsConfigValues: 'Valeurs de configuration', wsNaming: 'Nommage', wsMembers: 'Membres', wsMemories: '{count} souvenirs', wsNone: 'Aucun espace de travail pour l’instant : créez-en un dans le tableau de bord Magic Context pour mettre en commun les souvenirs entre projets.', wsNotReady: 'Mettez à jour le plugin Magic Context et démarrez une session pour activer les espaces de travail.', wsLoading: 'Chargement des espaces de travail...', wsCut: 'Tous les espaces de travail et membres ne sont pas affichés.',
  },
  de: {
    tabWorkspaces: 'Arbeitsbereiche', wsName: 'Name des Arbeitsbereichs', wsSharedCategories: 'Geteilte Kategorien', wsShared: 'geteilt', wsNotShared: 'nicht geteilt', wsProjectRules: 'Projektregeln', wsArchitecture: 'Architektur', wsConstraints: 'Einschränkungen', wsConfigValues: 'Konfigurationswerte', wsNaming: 'Benennung', wsMembers: 'Mitglieder', wsMemories: '{count} Erinnerungen', wsNone: 'Noch keine Arbeitsbereiche – legen Sie im Magic-Context-Dashboard einen an, um Erinnerungen projektübergreifend zu bündeln.', wsNotReady: 'Aktualisieren Sie das Magic-Context-Plugin und starten Sie eine Sitzung, um Arbeitsbereiche zu aktivieren.', wsLoading: 'Arbeitsbereiche werden geladen...', wsCut: 'Nicht alle Arbeitsbereiche und Mitglieder werden angezeigt.',
  },
  ja: {
    tabWorkspaces: 'ワークスペース', wsName: 'ワークスペース名', wsSharedCategories: '共有カテゴリ', wsShared: '共有する', wsNotShared: '共有しない', wsProjectRules: 'プロジェクトのルール', wsArchitecture: 'アーキテクチャ', wsConstraints: '制約', wsConfigValues: '設定値', wsNaming: '命名', wsMembers: 'メンバー', wsMemories: 'メモリ {count} 件', wsNone: 'ワークスペースはまだありません。Magic Context ダッシュボードで作成すると、プロジェクト間でメモリを共有できます。', wsNotReady: 'ワークスペースを有効にするには、Magic Context プラグインを更新してセッションを開始してください。', wsLoading: 'ワークスペースを読み込み中...', wsCut: '一部のワークスペースとメンバーは表示されていません。',
  },
  ko: {
    tabWorkspaces: '워크스페이스', wsName: '워크스페이스 이름', wsSharedCategories: '공유 범주', wsShared: '공유함', wsNotShared: '공유 안 함', wsProjectRules: '프로젝트 규칙', wsArchitecture: '아키텍처', wsConstraints: '제약 조건', wsConfigValues: '설정 값', wsNaming: '명명', wsMembers: '구성원', wsMemories: '메모리 {count}개', wsNone: '아직 워크스페이스가 없습니다. Magic Context 대시보드에서 만들면 프로젝트 간에 메모리를 모을 수 있습니다.', wsNotReady: '워크스페이스를 사용하려면 Magic Context 플러그인을 업데이트하고 세션을 시작하세요.', wsLoading: '워크스페이스를 불러오는 중...', wsCut: '일부 워크스페이스와 구성원은 표시되지 않습니다.',
  },
  pl: {
    tabWorkspaces: 'Przestrzenie robocze', wsName: 'Nazwa przestrzeni roboczej', wsSharedCategories: 'Udostępniane kategorie', wsShared: 'udostępniana', wsNotShared: 'nieudostępniana', wsProjectRules: 'Zasady projektu', wsArchitecture: 'Architektura', wsConstraints: 'Ograniczenia', wsConfigValues: 'Wartości konfiguracji', wsNaming: 'Nazewnictwo', wsMembers: 'Członkowie', wsMemories: 'Wspomnienia: {count}', wsNone: 'Nie ma jeszcze przestrzeni roboczych — utwórz ją w panelu Magic Context, aby łączyć wspomnienia między projektami.', wsNotReady: 'Zaktualizuj wtyczkę Magic Context i rozpocznij sesję, aby włączyć przestrzenie robocze.', wsLoading: 'Ładowanie przestrzeni roboczych...', wsCut: 'Nie wszystkie przestrzenie robocze i członkowie są pokazani.',
  },
  'pt-BR': {
    tabWorkspaces: 'Espaços de trabalho', wsName: 'Nome do espaço de trabalho', wsSharedCategories: 'Categorias compartilhadas', wsShared: 'compartilhada', wsNotShared: 'não compartilhada', wsProjectRules: 'Regras do projeto', wsArchitecture: 'Arquitetura', wsConstraints: 'Restrições', wsConfigValues: 'Valores de configuração', wsNaming: 'Nomenclatura', wsMembers: 'Membros', wsMemories: '{count} memórias', wsNone: 'Ainda não há espaços de trabalho — crie um no painel do Magic Context para reunir memórias entre projetos.', wsNotReady: 'Atualize o plugin Magic Context e inicie uma sessão para ativar os espaços de trabalho.', wsLoading: 'Carregando espaços de trabalho...', wsCut: 'Nem todos os espaços de trabalho e membros são exibidos.',
  },
  tr: {
    tabWorkspaces: 'Çalışma alanları', wsName: 'Çalışma alanı adı', wsSharedCategories: 'Paylaşılan kategoriler', wsShared: 'paylaşılıyor', wsNotShared: 'paylaşılmıyor', wsProjectRules: 'Proje kuralları', wsArchitecture: 'Mimari', wsConstraints: 'Kısıtlamalar', wsConfigValues: 'Yapılandırma değerleri', wsNaming: 'Adlandırma', wsMembers: 'Üyeler', wsMemories: '{count} bellek kaydı', wsNone: 'Henüz çalışma alanı yok — bellek kayıtlarını projeler arasında birleştirmek için Magic Context panosunda bir tane oluşturun.', wsNotReady: 'Çalışma alanlarını etkinleştirmek için Magic Context eklentisini güncelleyin ve bir oturum başlatın.', wsLoading: 'Çalışma alanları yükleniyor...', wsCut: 'Çalışma alanlarının ve üyelerin tümü gösterilmiyor.',
  },
  uk: {
    tabWorkspaces: 'Робочі простори', wsName: 'Назва робочого простору', wsSharedCategories: 'Спільні категорії', wsShared: 'спільна', wsNotShared: 'не спільна', wsProjectRules: 'Правила проєкту', wsArchitecture: 'Архітектура', wsConstraints: 'Обмеження', wsConfigValues: 'Значення конфігурації', wsNaming: 'Іменування', wsMembers: 'Учасники', wsMemories: 'Спогади: {count}', wsNone: 'Робочих просторів ще немає — створіть його на панелі Magic Context, щоб об’єднати спогади між проєктами.', wsNotReady: 'Оновіть плагін Magic Context і почніть сесію, щоб увімкнути робочі простори.', wsLoading: 'Завантаження робочих просторів...', wsCut: 'Показано не всі робочі простори та учасників.',
  },
  'zh-CN': {
    tabWorkspaces: '工作区', wsName: '工作区名称', wsSharedCategories: '共享类别', wsShared: '已共享', wsNotShared: '未共享', wsProjectRules: '项目规则', wsArchitecture: '架构', wsConstraints: '约束', wsConfigValues: '配置值', wsNaming: '命名', wsMembers: '成员', wsMemories: '{count} 条记忆', wsNone: '还没有工作区——请在 Magic Context 仪表板中创建一个，以便在项目之间汇集记忆。', wsNotReady: '请更新 Magic Context 插件并启动一个会话以启用工作区。', wsLoading: '正在加载工作区...', wsCut: '未显示全部工作区和成员。',
  },
  'zh-TW': {
    tabWorkspaces: '工作區', wsName: '工作區名稱', wsSharedCategories: '共用類別', wsShared: '已共用', wsNotShared: '未共用', wsProjectRules: '專案規則', wsArchitecture: '架構', wsConstraints: '限制', wsConfigValues: '設定值', wsNaming: '命名', wsMembers: '成員', wsMemories: '{count} 則記憶', wsNone: '尚無工作區——請在 Magic Context 儀表板中建立一個，以便在專案之間彙集記憶。', wsNotReady: '請更新 Magic Context 外掛並啟動一個工作階段以啟用工作區。', wsLoading: '正在載入工作區...', wsCut: '未顯示全部工作區和成員。',
  },
};
