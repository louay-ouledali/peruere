/** Programs the AI doesn't touch, whatever the permission level. Each with the reason the user and the model get to read. */
const CLOSED: [names: string, why: string][] = [
  ['windowsterminal openconsole conhost cmd powershell pwsh powershell_ise wsl wslhost bash mintty putty kitty alacritty wezterm-gui hyper tabby', 'Commands are never typed into a terminal window. In a chat with a folder there is a tool for commands, where each one is looked at first.'],
  ['regedit mmc taskschd msconfig gpedit services perfmon systemsettings control rundll32 systempropertiesadvanced useraccountcontrolsettings', 'Settings of Windows itself stay in the user\'s hands.'],
  ['taskmgr procexp procexp64 processhacker systeminformer', 'It can end any program, so it stays in the user\'s hands.'],
  ['securityhealthui sechealthui securityhealthsystray msmpeng consent credentialuibroker lockapp logonui', 'Security windows are for the user alone.'],
  ['ghelper armourycrate asusoptimization nvcplui nvidiaapp nvidia-smi nvcontainer msiafterburner rtss throttlestop fancontrol xtuservice intelgraphicssoftware igcc radeonsoftware ryzenmaster hwinfo64 furmark precisionx occt', 'It changes how the hardware runs, so it stays in the user\'s hands.'],
  ['1password bitwarden keepass keepassxc dashlane lastpass enpass protonpass nordpass keeper keeperpasswordmanager authy', 'It holds passwords.'],
  ['explorer', 'For files there are tools of their own, in a chat with a folder.'],
  ['chrome msedge firefox brave opera opera_gx vivaldi chromium arc iexplore librewolf waterfox zen thorium', 'This is the user\'s own browser, with everything they are signed in to. Open the address with open instead: that uses a browser of its own.'],
  ['code code-insiders cursor windsurf devenv idea64 pycharm64 webstorm64 rider64 clion64 goland64 phpstorm64 rubymine64 androidstudio64 sublime_text zed', 'It can run commands. For code there are chats of their own.'],
  ['mstsc msrdc teamviewer anydesk rustdesk vmware vmware-view vmconnect virtualboxvm virtualbox parsecd vncviewer', 'It controls another computer.'],
  ['claude chatgpt copilot ollama lm studio jan msty', 'It is another AI, and two of them giving each other orders is asking for trouble.'],
]
const BY_NAME = new Map(CLOSED.flatMap(([names, why]) => names.replace('lm studio', 'lm~studio').split(' ').map((n) => [n.replace('~', ' '), why] as const)))
const bare = (program: string): string => program.toLowerCase().replace(/\.(exe|msc|cpl|lnk)$/, '')

/** Why this program is off limits. undefined when it may be used after the user agreed. */
export function closed(program: string): string | undefined {
  if (program === 'unknown') return 'Windows doesn\'t say which program this is. It may run as administrator.'
  return BY_NAME.get(bare(program))
}
/** The same for an entry of the start menu, before it runs. Its id often holds the program's file. */
export function closedApp(app: { name: string; id: string }): string | undefined {
  const file = /([^\\/]+\.(?:exe|msc|cpl))$/i.exec(app.id)?.[1]
  const name = app.name.toLowerCase(), names = [name, name.replace(/^(windows|google|microsoft|mozilla|nvidia|msi|asus) /, '')].flatMap((n) => [n, n.replace(/ /g, '')])
  const known = (file && closed(file)) || names.map((n) => BY_NAME.get(n)).find((w) => w)
  if (known) return known
  if (/\b(terminal|command prompt|eingabeaufforderung|invite de commandes|powershell|console|git bash|git cmd|developer .*prompt|registry|registrierung|registre|task manager|gestionnaire des t|task scheduler|control panel|system configuration|recovery drive|disk cleanup|windows tools|settings|einstellungen|param[eè]tres|security|sicherheit|administrative)\b/i.test(app.name)) return 'It belongs to Windows itself, or it can run commands. The user can open it.'
  if (/\b(uninstall|deinstall|d[ée]sinstall|desinstalar)/i.test(app.name)) return 'It removes a program. Only the user should do that.'
  return undefined
}
