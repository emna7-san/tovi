/* 多言語対応。日本語の文言をキーにして、画面に出た文字を言語ごとに置き換える。
   host/i18n.js が原本。client/i18n.js は同じ内容のコピー (npm run i18n で同期)。 */
(function () {
  const LANGS = { ja: '日本語', en: 'English', zh: '简体中文', ko: '한국어', es: 'Español' };
  // [ja, en, zh, ko, es]
  const D = [
    ['待機中', 'Idle', '待机中', '대기 중', 'En espera'],
    ['共有中', 'Sharing', '共享中', '공유 중', 'Compartiendo'],
    ['画面を共有する', 'Share your screen', '共享屏幕', '화면 공유', 'Comparte tu pantalla'],
    ['画面全体', 'Entire screen', '整个屏幕', '전체 화면', 'Pantalla completa'],
    ['アプリ', 'App', '应用', '앱', 'Aplicación'],
    ['共有を始める', 'Start sharing', '开始共享', '공유 시작', 'Empezar a compartir'],
    ['⚠ 共有中のアプリは管理者権限（または保護された状態）で動いているため、このままだと操作が届かない可能性があります。', '⚠ The shared app is running as administrator (or is protected), so input may not reach it.', '⚠ 共享的应用以管理员权限（或受保护状态）运行，操作可能无法传到。', '⚠ 공유 중인 앱이 관리자 권한(또는 보호된 상태)으로 실행 중이라 입력이 전달되지 않을 수 있습니다.', '⚠ La aplicación compartida se ejecuta como administrador (o está protegida); puede que no reciba los controles.'],
    ['届かないときは、このアプリを「管理者として実行」で起動し直してください。', 'If it does not work, restart this app with "Run as administrator".', '如果无效，请用“以管理员身份运行”重新启动本应用。', '작동하지 않으면 이 앱을 "관리자 권한으로 실행"으로 다시 시작하세요.', 'Si no funciona, reinicia esta aplicación con «Ejecutar como administrador».'],
    ['共有先を切り替える', 'Switch source', '切换共享内容', '공유 대상 변경', 'Cambiar origen'],
    ['招待リンク', 'Invite link', '邀请链接', '초대 링크', 'Enlace de invitación'],
    ['リンクを再発行', 'New link', '重新生成链接', '링크 재발급', 'Nuevo enlace'],
    ['今のリンクを無効にして新しく発行します', 'Invalidate the current link and create a new one', '使当前链接失效并生成新链接', '현재 링크를 무효화하고 새로 발급합니다', 'Invalida el enlace actual y crea uno nuevo'],
    ['コピー', 'Copy', '复制', '복사', 'Copiar'],
    ['コピーしました', 'Copied', '已复制', '복사됨', 'Copiado'],
    ['コピーできませんでした', 'Could not copy', '复制失败', '복사하지 못했습니다', 'No se pudo copiar'],
    ['プレイヤー', 'Players', '玩家', '플레이어', 'Jugadores'],
    ['1人ずつ', 'One at a time', '轮流操作', '한 명씩', 'Uno por uno'],
    ['全員同時', 'Everyone', '同时操作', '모두 동시에', 'Todos a la vez'],
    ['全員の操作を止める', 'Stop everyone', '停止所有人的操作', '모두의 조작 중지', 'Detener a todos'],
    ['共有を終了', 'Stop sharing', '结束共享', '공유 종료', 'Dejar de compartir'],
    ['画質', 'Quality', '画质', '화질', 'Calidad'],
    ['軽量', 'Light', '轻量', '경량', 'Ligera'],
    ['標準', 'Standard', '标准', '표준', 'Estándar'],
    ['高画質', 'High', '高画质', '고화질', 'Alta'],
    ['エンコード', 'Encoder', '编码', '인코딩', 'Codificador'],
    ['自動', 'Auto', '自动', '자동', 'Auto'],
    ['閉じる', 'Close', '关闭', '닫기', 'Cerrar'],
    ['設定', 'Settings', '设置', '설정', 'Ajustes'],
    ['選ぶとすぐ切り替わります。参加者の接続は切れません。', 'It switches right away. Players stay connected.', '选择后立即切换，参加者不会断开。', '선택하면 바로 바뀝니다. 참가자의 연결은 끊기지 않습니다.', 'Cambia al instante. Los jugadores siguen conectados.'],
    ['ネットワークに接続されていません。', 'Not connected to a network.', '未连接到网络。', '네트워크에 연결되어 있지 않습니다.', 'Sin conexión de red.'],
    ['仮想ゲームパッド:', 'Virtual gamepad:', '虚拟手柄：', '가상 게임패드:', 'Mando virtual:'],
    ['利用できます', 'available', '可用', '사용 가능', 'disponible'],
    ['ドライバー未導入', 'driver not installed', '未安装驱动', '드라이버 미설치', 'controlador no instalado'],
    ['ゲームパッドを有効にする', 'Enable gamepad', '启用手柄', '게임패드 켜기', 'Activar mando'],
    ['未設定', 'not set up', '未设置', '설정 안 됨', 'sin configurar'],
    ['（キーボード・マウスは使えます）', '(keyboard and mouse still work)', '（键盘和鼠标仍可使用）', '(키보드와 마우스는 사용 가능)', '(teclado y ratón funcionan)'],
    ['初期化に失敗', 'failed to start', '初始化失败', '초기화 실패', 'error al iniciar'],
    ['利用不可', 'unavailable', '不可用', '사용 불가', 'no disponible'],
    ['つないでいます…', 'Connecting…', '正在连接…', '연결하는 중…', 'Conectando…'],
    ['失敗しました', 'Failed', '失败', '실패했습니다', 'Error'],
    ['共有できるアプリが見つかりません', 'No apps available to share', '没有可共享的应用', '공유할 수 있는 앱이 없습니다', 'No hay aplicaciones para compartir'],
    ['（メイン）', '(main)', '（主）', '(메인)', '(principal)'],
    ['GPUエンコードを再起動しています…', 'Restarting GPU encoder…', '正在重启GPU编码…', 'GPU 인코딩을 다시 시작하는 중…', 'Reiniciando el codificador GPU…'],
    ['GPUエンコードが止まりました。CPUに切り替えたので、もう一度共有してください', 'The GPU encoder stopped. Switched to CPU; please start sharing again.', 'GPU编码已停止，已切换为CPU，请重新共享。', 'GPU 인코딩이 멈췄습니다. CPU로 전환했으니 다시 공유해 주세요.', 'El codificador GPU se detuvo. Se cambió a CPU; vuelve a compartir.'],
    ['NVIDIA GPU(NVENC)でエンコード', 'Encode with NVIDIA GPU (NVENC)', '使用NVIDIA GPU(NVENC)编码', 'NVIDIA GPU(NVENC)로 인코딩', 'Codificar con GPU NVIDIA (NVENC)'],
    ['利用できません', 'Unavailable', '不可用', '사용할 수 없습니다', 'No disponible'],
    ['回線が不安定なので、画質を下げました', 'Connection is unstable; lowered the quality.', '网络不稳定，已降低画质。', '회선이 불안정해 화질을 낮췄습니다.', 'La conexión es inestable; se bajó la calidad.'],
    ['回線が安定したので、画質を戻しました', 'Connection is stable again; restored the quality.', '网络已稳定，已恢复画质。', '회선이 안정되어 화질을 되돌렸습니다.', 'La conexión se estabilizó; se restauró la calidad.'],
    ['全員の操作を止めました', 'Stopped everyone\'s input', '已停止所有人的操作', '모두의 조작을 중지했습니다', 'Se detuvo el control de todos'],
    ['接続中…', 'Connecting…', '连接中…', '연결 중…', 'Conectando…'],
    ['接続しました', 'Connected', '已连接', '연결됨', 'Conectado'],
    ['操作中', 'Playing', '操作中', '조작 중', 'Jugando'],
    ['取り戻す', 'Take back', '收回', '회수', 'Quitar'],
    ['操作権を渡す', 'Give control', '给予操作权', '조작권 주기', 'Dar el control'],
    ['退出させる', 'Remove', '移出', '내보내기', 'Expulsar'],
    ['エンコード:', 'Encoder:', '编码：', '인코딩:', 'Codificador:'],
    ['GPU（NVENC）', 'GPU (NVENC)', 'GPU（NVENC）', 'GPU(NVENC)', 'GPU (NVENC)'],
    ['GPU（ハードウェア）', 'GPU (hardware)', 'GPU（硬件）', 'GPU(하드웨어)', 'GPU (hardware)'],
    ['CPU（ソフトウェア）', 'CPU (software)', 'CPU（软件）', 'CPU(소프트웨어)', 'CPU (software)'],
    ['（GPU内だけで処理）', '(processed entirely on the GPU)', '（全程在GPU内处理）', '(GPU 안에서만 처리)', '(procesado solo en la GPU)'],
    ['（画面取り込みはCPUを経由）', '(screen capture goes through the CPU)', '（屏幕捕获经过CPU）', '(화면 캡처는 CPU를 거침)', '(la captura pasa por la CPU)'],
    ['回線', 'Network', '网络', '회선', 'Red'],
    ['準備', 'Preparing', '准备', '준비', 'Preparación'],
    ['画面の取得', 'Capturing the screen', '获取屏幕', '화면 가져오기', 'Captura de pantalla'],
    ['接続サーバーの起動', 'Starting the connection server', '启动连接服务', '연결 서버 시작', 'Inicio del servidor de conexión'],
    ['不明', 'unknown', '未知', '알 수 없음', 'desconocido'],
    [' ・ 標準方式で共有します', ' ・ Sharing with the standard method', ' ・ 将使用标准方式共享', ' ・ 표준 방식으로 공유합니다', ' ・ Se compartirá con el método estándar'],
    ['このアプリの音だけを共有します', 'Sharing audio from this app only', '仅共享此应用的声音', '이 앱의 소리만 공유합니다', 'Se compartirá solo el audio de esta aplicación'],
    ['この環境では音声を共有できません (映像のみ)', 'Audio can\'t be shared here (video only)', '此环境无法共享声音（仅视频）', '이 환경에서는 소리를 공유할 수 없습니다 (영상만)', 'No se puede compartir audio aquí (solo vídeo)'],
    ['仮想ゲームパッドを使えるようになりました', 'The virtual gamepad is ready', '虚拟手柄已可使用', '가상 게임패드를 사용할 수 있습니다', 'El mando virtual está listo'],
    ['新しいリンクを発行しました', 'Created a new link', '已生成新链接', '새 링크를 발급했습니다', 'Se creó un nuevo enlace'],
    ['共有を開始すると、切り替えられます', 'You can switch after sharing starts', '开始共享后才能切换', '공유를 시작하면 바꿀 수 있습니다', 'Podrás cambiar cuando empieces a compartir'],
    ['（アプリの音のみ）', '(app audio only)', '（仅应用声音）', '(앱 소리만)', '(solo audio de la aplicación)'],
    ['参加の許可を待っています', 'Waiting for approval', '等待允许加入', '참가 승인 대기 중', 'Esperando aprobación'],
    ['許可', 'Allow', '允许', '허용', 'Permitir'],
    ['拒否', 'Deny', '拒绝', '거부', 'Rechazar'],
    ['このキーは使えません', 'This key can\'t be used', '不能使用此按键', '이 키는 사용할 수 없습니다', 'No se puede usar esta tecla'],
    ['Ctrl・Alt・Shift のどれかと一緒に押してください', 'Press it together with Ctrl, Alt or Shift', '请与 Ctrl、Alt 或 Shift 一起按下', 'Ctrl, Alt, Shift 중 하나와 함께 누르세요', 'Púlsala junto con Ctrl, Alt o Shift'],
    ['ショートカットキー', 'Shortcuts', '快捷键', '단축키', 'Atajos de teclado'],
    ['共有の開始 / 終了', 'Start / stop sharing', '开始 / 结束共享', '공유 시작 / 종료', 'Iniciar / detener'],
    ['このアプリを表示 / 最小化', 'Show / hide this app', '显示 / 最小化本应用', '이 앱 표시 / 최소화', 'Mostrar / minimizar esta app'],
    ['キーを押してください…', 'Press a key…', '请按下按键…', '키를 누르세요…', 'Pulsa una tecla…'],
    ['初期値', 'Reset', '恢复默认', '초기값', 'Restablecer'],
    ['⚠ 他のアプリが使っているため登録できませんでした', '⚠ Already used by another app', '⚠ 已被其他应用占用，无法注册', '⚠ 다른 앱이 사용 중이라 등록하지 못했습니다', '⚠ Otra aplicación ya la usa'],
    ['Esc でキャンセル / Backspace で解除', 'Esc to cancel / Backspace to clear', 'Esc 取消 / Backspace 清除', 'Esc 취소 / Backspace 해제', 'Esc para cancelar / Retroceso para borrar'],
    ['映像と音声', 'Video & audio', '视频和音频', '영상과 소리', 'Vídeo y audio'],
    ['フレームレート上限 (fps)', 'Frame rate limit (fps)', '帧率上限 (fps)', '프레임 속도 상한 (fps)', 'Límite de fotogramas (fps)'],
    ['プリセット', 'Preset', '预设', '프리셋', 'Predefinido'],
    ['元のサイズ', 'Original', '原始大小', '원본 크기', 'Original'],
    ['解像度', 'Resolution', '分辨率', '해상도', 'Resolución'],
    ['ビットレート', 'Bitrate', '码率', '비트레이트', 'Tasa de bits'],
    ['音声を共有する', 'Share audio', '共享声音', '소리 공유', 'Compartir audio'],
    ['アプリの音だけを共有する', 'Share only the app\'s audio', '仅共享应用的声音', '앱의 소리만 공유', 'Compartir solo el audio de la app'],
    ['マウスカーソルを映像に映す', 'Show the mouse cursor in the video', '在视频中显示鼠标光标', '영상에 마우스 커서 표시', 'Mostrar el cursor en el vídeo'],
    ['参加と操作', 'Joining & control', '参加与操作', '참가와 조작', 'Participación y control'],
    ['最大参加人数', 'Max players', '最大参加人数', '최대 참가 인원', 'Máximo de jugadores'],
    ['参加を承認制にする', 'Require approval to join', '加入需要批准', '참가를 승인제로 하기', 'Pedir aprobación para unirse'],
    ['最初に入った人に操作権を渡す', 'Give control to the first person who joins', '把操作权交给第一个加入的人', '처음 들어온 사람에게 조작권 주기', 'Dar el control a quien entre primero'],
    ['Windows の起動時に自動で開く', 'Open automatically when Windows starts', 'Windows 启动时自动打开', 'Windows 시작 시 자동 실행', 'Abrir al iniciar Windows'],
    ['診断情報をコピー', 'Copy diagnostics', '复制诊断信息', '진단 정보 복사', 'Copiar diagnóstico'],
    ['このウィンドウを録画・配信に映さない', 'Hide this window from recordings and streams', '录制和直播时隐藏此窗口', '녹화·방송에 이 창을 표시하지 않기', 'Ocultar esta ventana en grabaciones y emisiones'],
    ['言語', 'Language', '语言', '언어', 'Idioma'],
    ['システムの設定に合わせる', 'Same as system', '跟随系统', '시스템 설정 따르기', 'Igual que el sistema'],
    // 友達側
    ['参加する', 'Join', '加入', '참가', 'Unirse'],
    ['名前を入力して参加してください。操作するには、ホストから操作権をもらいます。', 'Enter your name and join. To play, the host needs to give you control.', '请输入名字后加入。要操作需要主持人给你操作权。', '이름을 입력하고 참가하세요. 조작하려면 호스트에게 조작권을 받아야 합니다.', 'Escribe tu nombre y únete. Para jugar, el anfitrión debe darte el control.'],
    ['🎮 ゲームパッド、キーボード、マウスで操作できます', '🎮 Play with a gamepad, keyboard or mouse', '🎮 可用手柄、键盘和鼠标操作', '🎮 게임패드, 키보드, 마우스로 조작할 수 있습니다', '🎮 Juega con mando, teclado o ratón'],
    ['あなたの名前', 'Your name', '你的名字', '이름', 'Tu nombre'],
    ['ホストを待っています…', 'Waiting for the host…', '正在等待主持人…', '호스트를 기다리는 중…', 'Esperando al anfitrión…'],
    ['共有が始まると映像が表示されます', 'The video appears when sharing starts', '共享开始后会显示画面', '공유가 시작되면 영상이 표시됩니다', 'El vídeo aparecerá cuando empiece la transmisión'],
    ['共有が始まると自動で映ります', 'The video appears when sharing starts', '共享开始后会显示画面', '공유가 시작되면 영상이 표시됩니다', 'El vídeo aparecerá cuando empiece la transmisión'],
    ['接続中', 'Connecting', '连接中', '연결 중', 'Conectando'],
    ['マウス固定', 'Lock mouse', '锁定鼠标', '마우스 고정', 'Fijar ratón'],
    ['マウス固定（FPS用）', 'Lock mouse (for FPS games)', '锁定鼠标（用于FPS）', '마우스 고정 (FPS용)', 'Fijar ratón (para shooters)'],
    ['音量', 'Volume', '音量', '음량', 'Volumen'],
    ['全画面', 'Fullscreen', '全屏', '전체 화면', 'Pantalla completa'],
    ['接続しています…', 'Connecting…', '正在连接…', '연결하는 중…', 'Conectando…'],
    ['ホストの許可を待っています…', 'Waiting for the host to allow you…', '正在等待主持人允许…', '호스트의 허가를 기다리는 중…', 'Esperando el permiso del anfitrión…'],
    ['許可されると映像が表示されます', 'The video appears once you are allowed in', '获得允许后会显示画面', '허가되면 영상이 표시됩니다', 'El vídeo aparecerá cuando te dejen entrar'],
    ['満員です', 'Full', '人数已满', '가득 찼습니다', 'Completo'],
    ['参加人数の上限です', 'The player limit has been reached', '已达到参加人数上限', '참가 인원 한도에 도달했습니다', 'Se alcanzó el límite de jugadores'],
    ['退出しました', 'You left', '已退出', '나갔습니다', 'Has salido'],
    ['ホストにより退出しました', 'You were removed by the host', '已被主持人移出', '호스트에 의해 나갔습니다', 'El anfitrión te expulsó'],
    ['ネットワークに接続できません', 'No network connection', '无法连接网络', '네트워크에 연결할 수 없습니다', 'Sin conexión de red'],
    ['再接続しています…', 'Reconnecting…', '正在重新连接…', '다시 연결하는 중…', 'Reconectando…'],
    ['ホストに接続できません', 'Can\'t reach the host', '无法连接主持人', '호스트에 연결할 수 없습니다', 'No se puede conectar con el anfitrión'],
    ['リンクが正しいか確認してください', 'Check that the link is correct', '请确认链接是否正确', '링크가 올바른지 확인하세요', 'Comprueba que el enlace sea correcto'],
    ['接続に失敗しました', 'Connection failed', '连接失败', '연결에 실패했습니다', 'Error de conexión'],
    ['🎮 操作中', '🎮 Playing', '🎮 操作中', '🎮 조작 중', '🎮 Jugando'],
    ['👀 見ているだけ', '👀 Watching', '👀 仅观看', '👀 보기만 함', '👀 Solo mirando'],
    ['🎮 操作できます', '🎮 You can play', '🎮 可以操作', '🎮 조작할 수 있습니다', '🎮 Ya puedes jugar'],
    ['操作権が戻りました', 'Control was taken back', '操作权已被收回', '조작권이 회수되었습니다', 'Se te quitó el control'],
    ['操作権をもらうとマウスを使えます', 'You can use the mouse once you have control', '获得操作权后才能使用鼠标', '조작권을 받으면 마우스를 쓸 수 있습니다', 'Podrás usar el ratón cuando tengas el control'],
    ['マウス固定中 ― Esc で解除', 'Mouse locked ― press Esc to release', '鼠标已锁定 ― 按 Esc 解除', '마우스 고정 중 ― Esc로 해제', 'Ratón fijado ― pulsa Esc para soltar'],
    ['🎮 コントローラーを認識しました', '🎮 Controller detected', '🎮 已识别到手柄', '🎮 컨트롤러를 인식했습니다', '🎮 Mando detectado'],
    ['このブラウザは対応していません', 'This browser is not supported', '此浏览器不受支持', '이 브라우저는 지원하지 않습니다', 'Este navegador no es compatible'],
    ['Chrome / Edge / Safari の最新版で開いてください', 'Open it in the latest Chrome, Edge or Safari', '请用最新版 Chrome / Edge / Safari 打开', '최신 Chrome / Edge / Safari로 여세요', 'Ábrelo con la última versión de Chrome, Edge o Safari'],
  ];
  // 数値などを含む文言: [正規表現, {言語: テンプレート}]  ($1,$2 は取り出した部分 (それも翻訳))
  const R = [
    [/^画面 (\d+)$/, { en: 'Screen $1', zh: '屏幕 $1', ko: '화면 $1', es: 'Pantalla $1' }],
    [/^(.+) が参加しました$/s, { en: '$1 joined', zh: '$1 已加入', ko: '$1 님이 참가했습니다', es: '$1 se unió' }],
    [/^(.+) が退出しました$/s, { en: '$1 left', zh: '$1 已退出', ko: '$1 님이 나갔습니다', es: '$1 salió' }],
    [/^(.+) の操作権を戻しました$/s, { en: 'Took control back from $1', zh: '已收回 $1 的操作权', ko: '$1 님의 조작권을 회수했습니다', es: 'Se quitó el control a $1' }],
    [/^(.+) に操作権を渡しました$/s, { en: 'Gave control to $1', zh: '已把操作权交给 $1', ko: '$1 님에게 조작권을 주었습니다', es: 'Se dio el control a $1' }],
    [/^(.+) との接続に失敗しました。つなぎ直します$/s, { en: 'Connection to $1 failed. Reconnecting', zh: '与 $1 的连接失败，正在重连', ko: '$1 님과 연결하지 못했습니다. 다시 연결합니다', es: 'Falló la conexión con $1. Reconectando' }],
    [/^(.+) が参加を希望しています$/s, { en: '$1 wants to join', zh: '$1 想要加入', ko: '$1 님이 참가를 원합니다', es: '$1 quiere unirse' }],
    [/^準備しています… (\d+)%（初回のみ）$/, { en: 'Preparing… $1% (first time only)', zh: '准备中… $1%（仅首次）', ko: '준비하는 중… $1% (처음 한 번만)', es: 'Preparando… $1 % (solo la primera vez)' }],
    [/^共有先を「(.*)」に切り替えました(.*)$/s, { en: 'Switched to "$1"$2', zh: '已切换为“$1”$2', ko: '"$1"(으)로 바꿨습니다$2', es: 'Cambiado a «$1»$2' }],
    [/^切り替えに失敗しました: (.*)$/s, { en: 'Could not switch: $1', zh: '切换失败：$1', ko: '전환하지 못했습니다: $1', es: 'No se pudo cambiar: $1' }],
    [/^「(.*)」と同じです。別のキーにしてください$/s, { en: 'Same as "$1". Choose another key', zh: '与“$1”相同，请换一个按键', ko: '"$1"과(와) 같습니다. 다른 키를 고르세요', es: 'Igual que «$1». Elige otra tecla' }],
    [/^GPUエンコードを使えません: (.*) ・ 標準方式で共有します$/s, { en: 'GPU encoding unavailable: $1 ・ Sharing with the standard method', zh: '无法使用GPU编码：$1 ・ 将使用标准方式共享', ko: 'GPU 인코딩을 사용할 수 없습니다: $1 ・ 표준 방식으로 공유합니다', es: 'Codificación GPU no disponible: $1 ・ Se usará el método estándar' }],
    [/^GPUエンコードを開始できませんでした: (.*) ・ 標準方式で共有します$/s, { en: 'Could not start GPU encoding: $1 ・ Sharing with the standard method', zh: '无法启动GPU编码：$1 ・ 将使用标准方式共享', ko: 'GPU 인코딩을 시작하지 못했습니다: $1 ・ 표준 방식으로 공유합니다', es: 'No se pudo iniciar la codificación GPU: $1 ・ Se usará el método estándar' }],
    [/^この画面は (\d+)Hz なので、(\d+)fps で共有します$/, { en: 'This display is $1 Hz, so sharing at $2 fps', zh: '此屏幕为 $1Hz，将以 $2fps 共享', ko: '이 화면은 $1Hz라서 $2fps로 공유합니다', es: 'Esta pantalla es de $1 Hz; se comparte a $2 fps' }],
    [/^共有を開始できませんでした \((.*?): (.*)\)。選んだアプリが最小化・終了していないか確認して、もう一度お試しください。$/s, { en: 'Could not start sharing ($1: $2). Check that the app you picked is not minimized or closed, then try again.', zh: '无法开始共享（$1：$2）。请确认所选应用没有最小化或关闭，然后重试。', ko: '공유를 시작하지 못했습니다 ($1: $2). 선택한 앱이 최소화되거나 종료되지 않았는지 확인하고 다시 시도하세요.', es: 'No se pudo empezar a compartir ($1: $2). Comprueba que la aplicación elegida no esté minimizada ni cerrada e inténtalo de nuevo.' }],
    [/^新しい版 (.*) をダウンロード中…$/s, { en: 'Downloading version $1…', zh: '正在下载新版本 $1…', ko: '새 버전 $1 다운로드 중…', es: 'Descargando la versión $1…' }],
    [/^新しい版 (.*) の準備ができました。アプリを閉じると自動で更新されます$/s, { en: 'Version $1 is ready. It will update when you close the app', zh: '新版本 $1 已就绪，关闭应用后将自动更新', ko: '새 버전 $1 준비 완료. 앱을 닫으면 자동으로 업데이트됩니다', es: 'La versión $1 está lista. Se actualizará al cerrar la aplicación' }],
    [/^今のリンクを無効にして、新しいリンクを発行します。\n参加中の人は全員退出になります。$/, { en: 'This will invalidate the current link and create a new one.\nEveryone currently connected will be removed.', zh: '将使当前链接失效并生成新链接。\n正在参加的人会全部退出。', ko: '현재 링크를 무효화하고 새 링크를 발급합니다.\n참가 중인 사람은 모두 나가게 됩니다.', es: 'Se invalidará el enlace actual y se creará uno nuevo.\nTodos los conectados serán expulsados.' }],
    [/^制限: (.*)$/, { en: 'limit: $1', zh: '限制：$1', ko: '제한: $1', es: 'límite: $1' }],
    [/^ ・ 制限: (.*)$/, { en: ' ・ limit: $1', zh: ' ・ 限制：$1', ko: ' ・ 제한: $1', es: ' ・ límite: $1' }],
    [/^(\d+) 人$/, { en: '$1', zh: '$1 人', ko: '$1명', es: '$1' }],
  ];
  const IDX = { ja: 0, en: 1, zh: 2, ko: 3, es: 4 };
  const MAP = new Map(D.map((r) => [r[0], r]));

  const stored = () => { try { return localStorage.getItem('ptc-lang') || 'auto'; } catch (_) { return 'auto'; } };
  const sys = () => {
    const q = new URLSearchParams(location.search).get('lang');
    const l = String(q || navigator.language || 'en').toLowerCase();
    return LANGS[l.slice(0, 2)] ? l.slice(0, 2) : 'en';
  };
  let lang = 'ja';
  function resolve(pref) { return LANGS[pref] ? pref : sys(); }

  function tr(s) {
    if (lang === 'ja' || typeof s !== 'string') return s;
    const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/); const core = m[2];
    if (!core) return s;
    const row = MAP.get(core);
    if (row) return m[1] + row[IDX[lang]] + m[3];
    for (const [re, t] of R) {
      const x = core.match(re);
      if (x && t[lang]) return m[1] + t[lang].replace(/\$(\d)/g, (_, i) => tr(x[+i] || '')) + m[3];
    }
    return s;
  }

  const nodeOrig = new WeakMap();   // text node -> { ja, out }
  const attrOrig = new WeakMap();   // element -> { attr: {ja, out} }
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  function doText(n) {
    const v = n.nodeValue, o = nodeOrig.get(n);
    if (o && v === o.out) { const out = tr(o.ja); o.out = out; if (out !== v) n.nodeValue = out; return; }
    if (!/[^\x00-\x7f]|[A-Za-z]/.test(v)) return;
    const out = tr(v); nodeOrig.set(n, { ja: v, out }); if (out !== v) n.nodeValue = out;
  }
  function doEl(el) {
    for (const a of ATTRS) {
      if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      const v = el.getAttribute(a); let m = attrOrig.get(el); if (!m) { m = {}; attrOrig.set(el, m); }
      const o = m[a];
      if (o && v === o.out) { const out = tr(o.ja); o.out = out; if (out !== v) el.setAttribute(a, out); }
      else { const out = tr(v); m[a] = { ja: v, out }; if (out !== v) el.setAttribute(a, out); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    if (/^(SCRIPT|STYLE)$/.test(root.tagName)) return;
    doEl(root);
    for (const c of root.childNodes) walk(c);
  }
  let obs = null;
  function start() {
    walk(document.body); doEl(document.documentElement);
    obs = new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doEl(m.target);
        else for (const n of m.addedNodes) walk(n);
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function set(pref, persist) {
    if (persist) { try { localStorage.setItem('ptc-lang', pref); } catch (_) { /* ignore */ } }
    lang = resolve(pref);
    document.documentElement.lang = lang;
    if (document.body) { if (!obs) start(); else walk(document.body); }
  }
  lang = resolve(stored());
  document.documentElement.lang = lang;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { if (!obs) start(); });
  else start();
  window.I18N = { LANGS, tr, set, get: () => lang, pref: stored };
  window.tr = tr;
})();
