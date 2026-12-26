# Fluss: comandos do Premiere (Windows) pelo menu nativo da janela (WM_COMMAND), sem atalhos de teclado:
# funciona com qualquer mapa de atalhos do usuario e qualquer painel com o foco.
# Fica aberto enquanto o painel existe: compila uma vez e responde na hora.
# Entrada (uma linha JSON por pedido); saida: {"ok":true,"ms":123} ou {"ok":false,"code":"FLUSS_...","error":"..."}
# (codigos no catalogo src/error-codes.cjs; excecao sem codigo proprio: FLUSS_AGENT_ERROR_IN_<ACAO>, com a linha)
#   copy       Edit > Copy e confirma na area de transferencia que um clipe da timeline foi copiado
#   paste      Edit > Paste Attributes..., espera o dialogo, Enter, espera fechar ({"id":11301})
#   pasteclip  Edit > Paste (por cima, na agulha, nas trilhas com alvo)
#   undo       Edit > Undo
#   focus      Window > Timelines > <sequencia>: foco na timeline com essa sequencia ({"sequence":"..."})
#   menu       comandos por id, em ordem ({"action":"menu","ids":[32599,57634]})
#   menufind   id de um item pelo texto ({"action":"menufind","names":["Effect Controls"]})
#   idle       tempo sem teclado e mouse no computador ({"ok":true,"idleMs":1234})
param([int]$TimeoutMs = 4000)
$ErrorActionPreference = 'Stop'
# Respostas em UTF-8 (o painel le assim; as mensagens tem acentos). O arquivo tem BOM para o PowerShell 5.1 ler os acentos.
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class FcWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  // Muda a cada escrita na area de transferencia, sem abri-la (abrir disputa com o Premiere enquanto ele copia).
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  // Comando de menu (WM_COMMAND) direto na janela: não depende de qual painel tem o teclado nem dos atalhos.
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetMenuItemCount(IntPtr m);
  [DllImport("user32.dll")] public static extern IntPtr GetSubMenu(IntPtr m, int pos);
  [DllImport("user32.dll")] public static extern uint GetMenuItemID(IntPtr m, int pos);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetMenuString(IntPtr m, uint item, System.Text.StringBuilder s, int n, uint flags);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  // Id do primeiro item (em qualquer nivel, ate 3) cujo texto, sem & e sem atalho, e um dos nomes.
  public static int FindMenu(IntPtr win, string[] names) { return Find(GetMenu(win), names, 0); }
  static int Find(IntPtr menu, string[] names, int depth) {
    if (menu == IntPtr.Zero || depth > 3) return 0;
    for (int j = 0; j < GetMenuItemCount(menu); j++) {
      IntPtr sub = GetSubMenu(menu, j);
      if (sub != IntPtr.Zero) { int r = Find(sub, names, depth + 1); if (r != 0) return r; continue; }
      var s = new System.Text.StringBuilder(512); GetMenuString(menu, (uint)j, s, 512, 0x400);
      string t = s.ToString().Split('\t')[0].Replace("&", "").Trim();
      foreach (var n in names) if (string.Equals(t, n, StringComparison.OrdinalIgnoreCase)) return (int)GetMenuItemID(menu, j);
    }
    return 0;
  }
  public static List<IntPtr> Visible(uint pid) {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  // Janela principal: a visível do processo que tem a barra de menus. O MainWindowHandle do .NET fica guardado no
  // objeto do processo e pode apontar para outra janela (ex.: a de quando o painel abriu), sem menu.
  public static IntPtr MainFrame(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h) && GetMenu(h) != IntPtr.Zero) { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
  public static uint Owner(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static bool KeysUp() { return (GetAsyncKeyState(0x10) & 0x8000) == 0 && (GetAsyncKeyState(0x11) & 0x8000) == 0 && (GetAsyncKeyState(0x12) & 0x8000) == 0; }
  // Tempo sem teclado e mouse no computador (pré-aquecimento: roda numa pausa de quem usa).
  [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint size; public uint time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput info);
  public static long IdleMs() {
    var li = new LastInput(); li.size = 8;
    if (!GetLastInputInfo(ref li)) return -1;
    return (long)unchecked((uint)Environment.TickCount - li.time);
  }
}
'@

# Erro com codigo (o mesmo codigo para o mesmo problema).
function Fail([string]$code, [string]$msg) { $e = [System.Exception]::new($msg); $e.Data['code'] = $code; throw $e }
function WaitFor([scriptblock]$cond, [int]$ms = $TimeoutMs) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $ms) { if (& $cond) { return $true }; Start-Sleep -Milliseconds 15 }
  return $false
}
$script:ppro = $null
function Win($p) {
  $h = [FcWin]::MainFrame([uint32]$p.Id)
  if ($h -ne [IntPtr]::Zero) { return $h }
  $p.Refresh(); return $p.MainWindowHandle
}
function Premiere {
  # Procurar o processo custa ~100-200 ms: guarda o ultimo achado enquanto ele estiver vivo.
  $p = $script:ppro
  if (-not $p -or $p.HasExited) {
    $p = Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    $script:ppro = $p
  }
  if (-not $p) { Fail 'FLUSS_AGENT_PREMIERE_NOT_FOUND' 'Premiere não encontrado.' }
  # Nao disputa o teclado com a pessoa: espera Shift, Ctrl e Alt soltos.
  if (-not (WaitFor { [FcWin]::KeysUp() })) { Fail 'FLUSS_AGENT_KEYS_HELD' 'Solte as teclas Shift, Ctrl e Alt e aplique de novo.' }
  if ([FcWin]::Owner([FcWin]::GetForegroundWindow()) -ne [uint32]$p.Id) {
    [void][FcWin]::SetForegroundWindow((Win $p))
    if (-not (WaitFor { [FcWin]::Owner([FcWin]::GetForegroundWindow()) -eq [uint32]$p.Id } 1500)) { Fail 'FLUSS_AGENT_NOT_FOREGROUND' 'O Premiere não ficou em primeiro plano.' }
  }
  return $p
}

# Le o XML do clipe copiado (formato do Premiere). A area de transferencia pode estar ocupada enquanto o
# Premiere escreve: tenta algumas vezes.
function Clip-Text {
  for ($i = 0; $i -lt 15; $i++) {
    try {
      $d = [System.Windows.Forms.Clipboard]::GetDataObject()
      if ($d -and $d.GetDataPresent('PProAE/Exchange/TrackItem')) { return [Text.Encoding]::UTF8.GetString($d.GetData('PProAE/Exchange/TrackItem').ToArray()) }
      return ''
    } catch { Start-Sleep -Milliseconds 30 }
  }
  return ''
}

# Ids de comando padrao do Windows (os mesmos em todas as versoes e idiomas).
$MENU_COPY = 57634; $MENU_PASTE = 57637; $MENU_UNDO = 57643
function Command([int]$id) {
  $p = Premiere
  [void][FcWin]::SendMessage((Win $p), 0x0111, [IntPtr]$id, [IntPtr]::Zero)  # WM_COMMAND, espera tratar
}

# Edit > Copy e conferencia: o contador da area de transferencia precisa mudar depois dele e, com $expect, o clipe
# copiado precisa ter esse nome (o clipe-modelo leva um nome unico). Devolve o motivo em vez de falhar:
#   nochange  nada foi copiado (o foco nao esta na timeline)
#   wrong     outra coisa foi copiada (outro painel ou outro clipe)
function Copy-Clip([string]$expect, [int]$waitMs) {
  [void](Premiere)
  $seq = [FcWin]::GetClipboardSequenceNumber()
  Command $MENU_COPY
  if (-not (WaitFor { [FcWin]::GetClipboardSequenceNumber() -ne $seq } $waitMs)) { return 'nochange' }
  if (-not $expect) { Start-Sleep -Milliseconds 60; return 'ok' }
  # O nome pode vir com aspas e apostrofo escapados (&quot; &apos;), conforme a versao do Premiere.
  $names = @($expect, $expect.Replace('"', '&quot;').Replace("'", '&apos;'), $expect.Replace('"', '&#34;').Replace("'", '&#39;')) | Select-Object -Unique
  $found = $false
  $x = ''
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt 1000) {
    $x = Clip-Text
    if ($x) { foreach ($n in $names) { if ($x.Contains('<Name>' + $n + '</Name>')) { $found = $true; break } } }
    if ($found) { break }
    Start-Sleep -Milliseconds 30
  }
  if ($found) { return 'ok' }
  $script:copyInfo = Clip-Info $x $expect
  return 'wrong'
}

# Felix 26/12 (tester no Premiere 25.1, FLUSS_COPY_SOURCE_WRONG): o que veio na area de transferencia quando o nome
# nao bate, sem nenhum nome de clipe: os formatos, o tamanho do XML, quantos <Name> e onde o nome esperado aparece.
function Clip-Info([string]$x, [string]$expect) {
  $formats = ''
  try { $d = [System.Windows.Forms.Clipboard]::GetDataObject(); if ($d) { $formats = (@($d.GetFormats()) | Select-Object -First 8) -join '+' } } catch { $formats = 'ilegivel' }
  $tags = if ($x) { ([regex]::Matches($x, '<Name>')).Count } else { 0 }
  $where = if (-not $x) { 'sem-xml' }
    elseif ($x.Contains($expect)) { 'fora-de-Name' }
    elseif ($x.ToLowerInvariant().Contains($expect.ToLowerInvariant())) { 'maiusculas' }
    else { 'ausente' }
  $root = if ($x) { ([regex]::Match($x, '<(\w+)')).Groups[1].Value } else { '' }
  return 'formatos=' + $formats + ' xml=' + $x.Length + ' raiz=' + $root + ' tagsName=' + $tags + ' nome=' + $where + ' nomeChars=' + $expect.Length + ' ascii=' + [bool]($expect -match '^[\x20-\x7e]*$')
}

# Foco na timeline com a sequencia pedida: Window > Timelines > <nome> (o item do menu tem o nome da sequencia).
# Sem esse item, usa o atalho de settings.json (timelineKey), se houver; nunca Shift+3 por padrao (ele pula de
# sequencia quando a timeline ja esta em foco).
function Focus-Timeline([string]$sequence, [string]$timelineKey) {
  $p = Premiere
  $id = if ($sequence) { [FcWin]::FindMenu((Win $p), [string[]]@($sequence)) } else { 0 }
  if ($id) { Command $id }
  elseif ($timelineKey) { [System.Windows.Forms.SendKeys]::SendWait($timelineKey) }
  Start-Sleep -Milliseconds 80
}

# Edit > Paste Attributes... abre um dialogo modal: o comando vai por PostMessage (SendMessage ficaria preso no
# dialogo). O Enter confirma o dialogo (botao padrao), nao e atalho.
function Paste-Attributes([int]$id) {
  $p = Premiere
  $before = @([FcWin]::Visible([uint32]$p.Id))
  [void][FcWin]::PostMessage((Win $p), 0x0111, [IntPtr]$id, [IntPtr]::Zero)
  $script:dialog = [IntPtr]::Zero
  $opened = WaitFor {
    $fg = [FcWin]::GetForegroundWindow()
    if ($before -notcontains $fg -and [FcWin]::Owner($fg) -eq [uint32]$p.Id) { $script:dialog = $fg; return $true }
    return $false
  }
  if (-not $opened) { Fail 'FLUSS_PASTE_DIALOG_NOT_OPENED' 'O diálogo Colar atributos não abriu.' }
  Start-Sleep -Milliseconds 60
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  if (-not (WaitFor { -not ([FcWin]::IsWindowVisible($script:dialog)) })) { Fail 'FLUSS_PASTE_DIALOG_NOT_CLOSED' 'O diálogo Colar atributos não fechou.' }
}

function Reply($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

# Laco: um pedido por linha; termina quando o painel fecha a entrada.
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $req = $null
  try {
    $req = $line | ConvertFrom-Json
    $copyResult = 'ok'; $menuId = $null; $idleMs = $null; $script:copyInfo = ''
    switch ($req.action) {
      'idle'  { $idleMs = [FcWin]::IdleMs(); if ($idleMs -lt 0) { throw 'Tempo sem uso indisponível.' } }
      'ping'  { $script:ppro = Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
      'copy'  {
        $wait = if ($req.waitMs) { [int]$req.waitMs } else { $TimeoutMs }
        $copyResult = Copy-Clip ([string]$req.expect) $wait
      }
      'focus' { Focus-Timeline ([string]$req.sequence) ([string]$req.timelineKey) }
      'paste' { Paste-Attributes ([int]$(if ($req.id) { $req.id } else { 11301 })) }
      # Colar e Desfazer: o painel confere o efeito por script.
      'pasteclip' { Command $MENU_PASTE }
      'undo' { Command $MENU_UNDO }
      # Comandos do menu nativo do Premiere, em ordem (ex.: Window > Effect Controls, Edit > Copy, Edit > Paste).
      # SendMessage espera o Premiere tratar cada um.
      # Procura um item do menu pelo texto: {"action":"menufind","names":["Effect Controls","Controles de efeito"]}.
      'menufind' { $p = Premiere; $menuId = [FcWin]::FindMenu((Win $p), [string[]]@($req.names)) }
      'menu' {
        $p = Premiere
        foreach ($id in @($req.ids)) {
          [void][FcWin]::SendMessage((Win $p), 0x0111, [IntPtr][int]$id, [IntPtr]::Zero)
          Start-Sleep -Milliseconds 30
        }
      }
      default { Fail 'FLUSS_AGENT_UNKNOWN_ACTION' ('Pedido desconhecido: ' + $req.action) }
    }
    # 'continue' dentro de switch nao volta ao laco no PowerShell: o resultado do Copiar sai aqui.
    if ($copyResult -ne 'ok') { Reply @{ ok = $false; reason = $copyResult; info = $script:copyInfo; ms = $sw.ElapsedMilliseconds } }
    elseif ($null -ne $menuId) { Reply @{ ok = $true; id = $menuId; ms = $sw.ElapsedMilliseconds } }
    elseif ($null -ne $idleMs) { Reply @{ ok = $true; idleMs = $idleMs; ms = $sw.ElapsedMilliseconds } }
    else { Reply @{ ok = $true; ms = $sw.ElapsedMilliseconds } }
  } catch {
    # Codigo do Fail; senao a excecao do PowerShell, com a acao, a linha e o tipo (para o registro de erros).
    $code = [string]$_.Exception.Data['code']
    $action = if ($req -and $req.action) { [string]$req.action } else { 'pedido' }
    if (-not $code) { $code = 'FLUSS_AGENT_ERROR_IN_' + ($action.ToUpper() -replace '[^A-Z0-9]+', '_') }
    Reply @{ ok = $false; code = $code; error = ('Comando do Premiere: ' + $_.Exception.Message); action = $action
      line = $_.InvocationInfo.ScriptLineNumber; type = $_.Exception.GetType().Name; ms = $sw.ElapsedMilliseconds }
  }
}
