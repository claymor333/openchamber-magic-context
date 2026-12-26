// Text of the Projects view in the 12 OpenChamber locales.
import type { Locale } from '../command-view.js';

const en = {
  tabProjects: 'Projects', searchProjects: 'Search projects', projectCount: '{shown} of {total} projects', sessionCount: 'Sessions: {count}', memoryCount: 'Memories: {count}', lastActive: 'Active {age}', noActivity: 'No activity', noProjects: 'No projects.', noProjectMatch: 'No project matches the search.',
  loadingProjects: 'Loading projects…', backToProjects: 'Back to projects', workspaceTitle: 'workspace',
  pwAdd: 'Add to workspace', pwMove: 'Move to workspace', pwCurrent: 'Current workspace', pwClash: 'Already has a project named “{name}”', pwHome: 'Home directory projects stay isolated from workspace memory sharing.', pwFailed: 'Workspaces could not be loaded.', pwNone: 'No workspaces yet. Create one in Workspaces.', pwMoveTitle: 'Move “{project}” to “{name}”?', pwMoveLeave: 'It leaves “{from}”. In the categories that “{to}” shares, this project and the members of “{to}” can then see the memories that each of them shares.', pwMoveUndo: 'You can move it back. A recovery copy of the old values is kept.', pwMoveConfirm: 'Move',
  pwAddTitle: 'Add “{project}” to “{name}”?', pwAddShare: 'In the categories that the workspace shares, this project and the members of “{name}” can then see the memories that each of them shares.', pwAddUndo: 'You can remove it again in Workspaces.',
};

// Every locale has every key of `en`, or the type check fails.
export const projectsCopy: Record<Locale, typeof en> = {
  en,
  es: {
    tabProjects: 'Proyectos', searchProjects: 'Buscar proyectos', projectCount: '{shown} de {total} proyectos', sessionCount: 'Sesiones: {count}', memoryCount: 'Memorias: {count}', lastActive: 'Activo {age}', noActivity: 'Sin actividad', noProjects: 'No hay proyectos.', noProjectMatch: 'Ningún proyecto coincide con la búsqueda.',
    loadingProjects: 'Cargando proyectos…', backToProjects: 'Volver a los proyectos', workspaceTitle: 'espacio de trabajo',
    pwAdd: 'Añadir a un espacio de trabajo', pwMove: 'Mover a otro espacio de trabajo', pwCurrent: 'Espacio de trabajo actual', pwClash: 'Ya tiene un proyecto llamado «{name}»', pwHome: 'Los proyectos de la carpeta personal no comparten memoria con ningún espacio de trabajo.', pwFailed: 'No se pudieron cargar los espacios de trabajo.', pwNone: 'Aún no hay espacios de trabajo. Crea uno en Espacios de trabajo.', pwMoveTitle: '¿Mover «{project}» a «{name}»?', pwMoveLeave: 'Sale de «{from}». En las categorías que comparte «{to}», este proyecto y los miembros de «{to}» podrán ver entonces los recuerdos que comparte cada uno de ellos.', pwMoveUndo: 'Puedes devolverlo. Se guarda una copia de recuperación de los valores antiguos.', pwMoveConfirm: 'Mover',
    pwAddTitle: '¿Añadir «{project}» a «{name}»?', pwAddShare: 'En las categorías que comparte el espacio de trabajo, este proyecto y los miembros de «{name}» podrán ver entonces los recuerdos que comparte cada uno de ellos.', pwAddUndo: 'Puedes quitarlo de nuevo en Espacios de trabajo.',
  },
  fr: {
    tabProjects: 'Projets', searchProjects: 'Rechercher des projets', projectCount: '{shown} sur {total} projets', sessionCount: 'Sessions : {count}', memoryCount: 'Mémoires : {count}', lastActive: 'Actif {age}', noActivity: 'Aucune activité', noProjects: 'Aucun projet.', noProjectMatch: 'Aucun projet ne correspond à la recherche.',
    loadingProjects: 'Chargement des projets…', backToProjects: 'Retour aux projets', workspaceTitle: 'espace de travail',
    pwAdd: 'Ajouter à un espace de travail', pwMove: 'Déplacer vers un espace de travail', pwCurrent: 'Espace de travail actuel', pwClash: 'Contient déjà un projet nommé « {name} »', pwHome: 'Les projets du dossier personnel ne partagent leur mémoire avec aucun espace de travail.', pwFailed: 'Impossible de charger les espaces de travail.', pwNone: 'Aucun espace de travail pour l’instant. Créez-en un dans Espaces de travail.', pwMoveTitle: 'Déplacer « {project} » vers « {name} » ?', pwMoveLeave: 'Il quitte « {from} ». Dans les catégories que « {to} » partage, ce projet et les membres de « {to} » peuvent alors voir les souvenirs que chacun d’eux partage.', pwMoveUndo: 'Vous pouvez le remettre. Une copie de récupération des anciennes valeurs est conservée.', pwMoveConfirm: 'Déplacer',
    pwAddTitle: 'Ajouter « {project} » à « {name} » ?', pwAddShare: 'Dans les catégories que l’espace de travail partage, ce projet et les membres de « {name} » peuvent alors voir les souvenirs que chacun d’eux partage.', pwAddUndo: 'Vous pouvez le retirer dans Espaces de travail.',
  },
  de: {
    tabProjects: 'Projekte', searchProjects: 'Projekte suchen', projectCount: '{shown} von {total} Projekten', sessionCount: 'Sitzungen: {count}', memoryCount: 'Erinnerungen: {count}', lastActive: 'Aktiv {age}', noActivity: 'Keine Aktivität', noProjects: 'Keine Projekte.', noProjectMatch: 'Kein Projekt passt zur Suche.',
    loadingProjects: 'Projekte werden geladen…', backToProjects: 'Zurück zu den Projekten', workspaceTitle: 'Arbeitsbereich',
    pwAdd: 'Zu Arbeitsbereich hinzufügen', pwMove: 'In Arbeitsbereich verschieben', pwCurrent: 'Aktueller Arbeitsbereich', pwClash: 'Enthält bereits ein Projekt namens „{name}“', pwHome: 'Projekte im persönlichen Ordner teilen ihr Gedächtnis mit keinem Arbeitsbereich.', pwFailed: 'Arbeitsbereiche konnten nicht geladen werden.', pwNone: 'Noch keine Arbeitsbereiche. Lege einen unter Arbeitsbereiche an.', pwMoveTitle: '„{project}“ nach „{name}“ verschieben?', pwMoveLeave: 'Es verlässt „{from}“. In den Kategorien, die „{to}“ teilt, können dieses Projekt und die Mitglieder von „{to}“ dann die Erinnerungen sehen, die jedes von ihnen teilt.', pwMoveUndo: 'Du kannst es zurückverschieben. Eine Wiederherstellungskopie der alten Werte bleibt erhalten.', pwMoveConfirm: 'Verschieben',
    pwAddTitle: '„{project}“ zu „{name}“ hinzufügen?', pwAddShare: 'In den Kategorien, die der Arbeitsbereich teilt, können dieses Projekt und die Mitglieder von „{name}“ dann die Erinnerungen sehen, die jedes von ihnen teilt.', pwAddUndo: 'Du kannst es unter Arbeitsbereiche wieder entfernen.',
  },
  ja: {
    tabProjects: 'プロジェクト', searchProjects: 'プロジェクトを検索', projectCount: '{total} 件中 {shown} 件のプロジェクト', sessionCount: 'セッション: {count}', memoryCount: 'メモリ: {count}', lastActive: '{age}に活動', noActivity: '活動なし', noProjects: 'プロジェクトはありません。', noProjectMatch: '検索に一致するプロジェクトはありません。',
    loadingProjects: 'プロジェクトを読み込み中…', backToProjects: 'プロジェクト一覧に戻る', workspaceTitle: 'ワークスペース',
    pwAdd: 'ワークスペースに追加', pwMove: 'ワークスペースへ移動', pwCurrent: '現在のワークスペース', pwClash: '「{name}」という名前のプロジェクトがすでにあります', pwHome: 'ホームディレクトリのプロジェクトはワークスペースのメモリ共有の対象外です。', pwFailed: 'ワークスペースを読み込めませんでした。', pwNone: 'ワークスペースはまだありません。「ワークスペース」で作成してください。', pwMoveTitle: '「{project}」を「{name}」に移動しますか？', pwMoveLeave: '「{from}」から外れます。その後は「{to}」が共有するカテゴリで、このプロジェクトと「{to}」のメンバーが、それぞれの共有するメモリを互いに参照できるようになります。', pwMoveUndo: '元に戻すこともできます。以前の値の復元用コピーが保存されます。', pwMoveConfirm: '移動',
    pwAddTitle: '「{project}」を「{name}」に追加しますか？', pwAddShare: '追加後は、ワークスペースが共有するカテゴリで、このプロジェクトと「{name}」のメンバーが、それぞれの共有するメモリを互いに参照できるようになります。', pwAddUndo: '「ワークスペース」でいつでも外せます。',
  },
  ko: {
    tabProjects: '프로젝트', searchProjects: '프로젝트 검색', projectCount: '프로젝트 {total}개 중 {shown}개', sessionCount: '세션: {count}', memoryCount: '메모리: {count}', lastActive: '{age} 활동', noActivity: '활동 없음', noProjects: '프로젝트가 없습니다.', noProjectMatch: '검색과 일치하는 프로젝트가 없습니다.',
    loadingProjects: '프로젝트를 불러오는 중…', backToProjects: '프로젝트 목록으로 돌아가기', workspaceTitle: '워크스페이스',
    pwAdd: '워크스페이스에 추가', pwMove: '워크스페이스로 이동', pwCurrent: '현재 워크스페이스', pwClash: '“{name}”(이)라는 프로젝트가 이미 있습니다', pwHome: '홈 디렉터리 프로젝트는 워크스페이스 메모리 공유에서 제외됩니다.', pwFailed: '워크스페이스를 불러올 수 없습니다.', pwNone: '아직 워크스페이스가 없습니다. 워크스페이스에서 만드세요.', pwMoveTitle: '“{project}”을(를) “{name}”(으)로 이동할까요?', pwMoveLeave: '“{from}”에서 나갑니다. 이후에는 “{to}”의 공유 범주에서 이 프로젝트와 “{to}”의 구성원이 각자 공유하는 메모리를 서로 볼 수 있습니다.', pwMoveUndo: '다시 되돌릴 수 있습니다. 이전 값의 복구용 사본이 보관됩니다.', pwMoveConfirm: '이동',
    pwAddTitle: '“{project}”을(를) “{name}”에 추가할까요?', pwAddShare: '추가하면 워크스페이스가 공유하는 범주에서 이 프로젝트와 “{name}”의 구성원이 각자 공유하는 메모리를 서로 볼 수 있습니다.', pwAddUndo: '워크스페이스에서 다시 제거할 수 있습니다.',
  },
  pl: {
    tabProjects: 'Projekty', searchProjects: 'Szukaj projektów', projectCount: 'Projekty: {shown} z {total}', sessionCount: 'Sesje: {count}', memoryCount: 'Wspomnienia: {count}', lastActive: 'Aktywność {age}', noActivity: 'Brak aktywności', noProjects: 'Brak projektów.', noProjectMatch: 'Żaden projekt nie pasuje do wyszukiwania.',
    loadingProjects: 'Wczytywanie projektów…', backToProjects: 'Wróć do projektów', workspaceTitle: 'obszar roboczy',
    pwAdd: 'Dodaj do przestrzeni roboczej', pwMove: 'Przenieś do przestrzeni roboczej', pwCurrent: 'Bieżąca przestrzeń robocza', pwClash: 'Jest już projekt o nazwie „{name}”', pwHome: 'Projekty z folderu domowego nie dzielą pamięci z żadną przestrzenią roboczą.', pwFailed: 'Nie udało się wczytać przestrzeni roboczych.', pwNone: 'Nie ma jeszcze przestrzeni roboczych. Utwórz ją w sekcji Przestrzenie robocze.', pwMoveTitle: 'Przenieść „{project}” do „{name}”?', pwMoveLeave: 'Projekt opuszcza „{from}”. W kategoriach udostępnianych przez „{to}” ten projekt i członkowie „{to}” będą mogli widzieć wspomnienia, które każdy z nich udostępnia.', pwMoveUndo: 'Możesz go przenieść z powrotem. Zachowywana jest kopia zapasowa starych wartości.', pwMoveConfirm: 'Przenieś',
    pwAddTitle: 'Dodać „{project}” do „{name}”?', pwAddShare: 'W kategoriach udostępnianych przez przestrzeń roboczą ten projekt i członkowie „{name}” będą mogli widzieć wspomnienia, które każdy z nich udostępnia.', pwAddUndo: 'Możesz go ponownie usunąć w sekcji Przestrzenie robocze.',
  },
  'pt-BR': {
    tabProjects: 'Projetos', searchProjects: 'Buscar projetos', projectCount: '{shown} de {total} projetos', sessionCount: 'Sessões: {count}', memoryCount: 'Memórias: {count}', lastActive: 'Ativo {age}', noActivity: 'Sem atividade', noProjects: 'Nenhum projeto.', noProjectMatch: 'Nenhum projeto corresponde à busca.',
    loadingProjects: 'Carregando projetos…', backToProjects: 'Voltar aos projetos', workspaceTitle: 'espaço de trabalho',
    pwAdd: 'Adicionar a um espaço de trabalho', pwMove: 'Mover para um espaço de trabalho', pwCurrent: 'Espaço de trabalho atual', pwClash: 'Já existe um projeto chamado “{name}”', pwHome: 'Projetos da pasta pessoal não compartilham memória com nenhum espaço de trabalho.', pwFailed: 'Não foi possível carregar os espaços de trabalho.', pwNone: 'Ainda não há espaços de trabalho. Crie um em Espaços de trabalho.', pwMoveTitle: 'Mover “{project}” para “{name}”?', pwMoveLeave: 'Ele sai de “{from}”. Nas categorias que “{to}” compartilha, este projeto e os membros de “{to}” poderão então ver as memórias que cada um deles compartilha.', pwMoveUndo: 'Você pode movê-lo de volta. Uma cópia de recuperação dos valores antigos é guardada.', pwMoveConfirm: 'Mover',
    pwAddTitle: 'Adicionar “{project}” a “{name}”?', pwAddShare: 'Nas categorias que o espaço de trabalho compartilha, este projeto e os membros de “{name}” poderão então ver as memórias que cada um deles compartilha.', pwAddUndo: 'Você pode removê-lo novamente em Espaços de trabalho.',
  },
  tr: {
    tabProjects: 'Projeler', searchProjects: 'Proje ara', projectCount: '{total} projeden {shown} tanesi', sessionCount: 'Oturumlar: {count}', memoryCount: 'Anılar: {count}', lastActive: 'Son etkinlik {age}', noActivity: 'Etkinlik yok', noProjects: 'Proje yok.', noProjectMatch: 'Aramayla eşleşen proje yok.',
    loadingProjects: 'Projeler yükleniyor…', backToProjects: 'Projelere dön', workspaceTitle: 'çalışma alanı',
    pwAdd: 'Çalışma alanına ekle', pwMove: 'Çalışma alanına taşı', pwCurrent: 'Geçerli çalışma alanı', pwClash: '“{name}” adlı bir proje zaten var', pwHome: 'Ana dizindeki projeler hiçbir çalışma alanıyla bellek paylaşmaz.', pwFailed: 'Çalışma alanları yüklenemedi.', pwNone: 'Henüz çalışma alanı yok. Çalışma alanları bölümünden bir tane oluşturun.', pwMoveTitle: '“{project}” projesi “{name}” alanına taşınsın mı?', pwMoveLeave: '“{from}” alanından ayrılır. Bundan sonra “{to}” alanının paylaştığı kategorilerde bu proje ve “{to}” üyeleri, her birinin paylaştığı anıları görebilir.', pwMoveUndo: 'Geri taşıyabilirsiniz. Eski değerlerin bir kurtarma kopyası saklanır.', pwMoveConfirm: 'Taşı',
    pwAddTitle: '“{project}” projesi “{name}” alanına eklensin mi?', pwAddShare: 'Bundan sonra çalışma alanının paylaştığı kategorilerde bu proje ve “{name}” üyeleri, her birinin paylaştığı anıları görebilir.', pwAddUndo: 'Çalışma alanları bölümünden yeniden kaldırabilirsiniz.',
  },
  uk: {
    tabProjects: 'Проєкти', searchProjects: 'Пошук проєктів', projectCount: 'Проєкти: {shown} з {total}', sessionCount: 'Сеанси: {count}', memoryCount: 'Спогади: {count}', lastActive: 'Активність {age}', noActivity: 'Немає активності', noProjects: 'Проєктів немає.', noProjectMatch: 'Жоден проєкт не відповідає пошуку.',
    loadingProjects: 'Завантаження проєктів…', backToProjects: 'Назад до проєктів', workspaceTitle: 'робочий простір',
    pwAdd: 'Додати до робочого простору', pwMove: 'Перемістити до робочого простору', pwCurrent: 'Поточний робочий простір', pwClash: 'Уже є проєкт із назвою «{name}»', pwHome: 'Проєкти з домашньої теки не діляться пам’яттю з жодним робочим простором.', pwFailed: 'Не вдалося завантажити робочі простори.', pwNone: 'Робочих просторів ще немає. Створіть його в розділі «Робочі простори».', pwMoveTitle: 'Перемістити «{project}» до «{name}»?', pwMoveLeave: 'Проєкт залишає «{from}». Відтоді в категоріях, які поширює «{to}», цей проєкт і учасники «{to}» зможуть бачити спогади, якими ділиться кожен із них.', pwMoveUndo: 'Його можна повернути. Зберігається копія старих значень для відновлення.', pwMoveConfirm: 'Перемістити',
    pwAddTitle: 'Додати «{project}» до «{name}»?', pwAddShare: 'Відтоді в категоріях, які поширює робочий простір, цей проєкт і учасники «{name}» зможуть бачити спогади, якими ділиться кожен із них.', pwAddUndo: 'Його можна прибрати в розділі «Робочі простори».',
  },
  'zh-CN': {
    tabProjects: '项目', searchProjects: '搜索项目', projectCount: '{shown} / {total} 个项目', sessionCount: '会话：{count}', memoryCount: '记忆：{count}', lastActive: '{age}活跃', noActivity: '无活动', noProjects: '没有项目。', noProjectMatch: '没有匹配搜索的项目。',
    loadingProjects: '正在加载项目…', backToProjects: '返回项目列表', workspaceTitle: '工作区',
    pwAdd: '添加到工作区', pwMove: '移动到工作区', pwCurrent: '当前工作区', pwClash: '已有名为“{name}”的项目', pwHome: '主目录项目不参与工作区记忆共享。', pwFailed: '无法加载工作区。', pwNone: '还没有工作区。请在“工作区”中创建。', pwMoveTitle: '将“{project}”移动到“{name}”？', pwMoveLeave: '它将离开“{from}”。之后，在“{to}”共享的类别中，本项目与“{to}”的成员可以看到彼此共享的记忆。', pwMoveUndo: '可以再移回。旧值会保留一份恢复副本。', pwMoveConfirm: '移动',
    pwAddTitle: '将“{project}”添加到“{name}”？', pwAddShare: '之后，在工作区共享的类别中，本项目与“{name}”的成员可以看到彼此共享的记忆。', pwAddUndo: '可以在“工作区”中再次移除。',
  },
  'zh-TW': {
    tabProjects: '專案', searchProjects: '搜尋專案', projectCount: '{shown} / {total} 個專案', sessionCount: '工作階段：{count}', memoryCount: '記憶：{count}', lastActive: '{age}活動', noActivity: '無活動', noProjects: '沒有專案。', noProjectMatch: '沒有符合搜尋的專案。',
    loadingProjects: '專案載入中…', backToProjects: '返回專案列表', workspaceTitle: '工作區',
    pwAdd: '加入工作區', pwMove: '移至工作區', pwCurrent: '目前的工作區', pwClash: '已有名為「{name}」的專案', pwHome: '主目錄專案不參與工作區記憶共享。', pwFailed: '無法載入工作區。', pwNone: '尚無工作區。請在「工作區」中建立。', pwMoveTitle: '要將「{project}」移至「{name}」嗎？', pwMoveLeave: '它將離開「{from}」。之後，在「{to}」共用的類別中，本專案與「{to}」的成員可以看到彼此分享的記憶。', pwMoveUndo: '可以再移回。舊值會保留一份復原副本。', pwMoveConfirm: '移動',
    pwAddTitle: '要將「{project}」加入「{name}」嗎？', pwAddShare: '之後，在工作區共用的類別中，本專案與「{name}」的成員可以看到彼此分享的記憶。', pwAddUndo: '可以在「工作區」中再次移除。',
  },
};
