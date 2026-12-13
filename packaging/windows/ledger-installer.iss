; SocietyLedger-Demo-Setup.exe: installs SocietyLedger (DEMO, fictional counter software) as the
; Windows service "SocietyLedgerDemo" on the demo VM, so it looks like an office PC with "the bank
; software" and "our bridge" installed separately. Built by build-windows.ps1 with
;   /DAppVersion=...  /DSourceDir=<build dir>  /DOutputDir=<dist\windows>
; Silent: SocietyLedger-Demo-Setup.exe /SILENT [/folder=C:\SahakariExport]

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\..\dist\windows\build"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\dist\windows"
#endif

[Setup]
AppId={{3C1F7A9E-2B64-4D8F-A5E0-91B7C46D2F38}
AppName=SocietyLedger (demo)
AppVersion={#AppVersion}
AppVerName=SocietyLedger (demo) {#AppVersion}
AppPublisher=Sahakari Voice (fictional demo software)
DefaultDirName={autopf}\SocietyLedger Demo
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=SocietyLedger-Demo-Setup
LicenseFile=..\..\LICENSE
WizardStyle=modern
ShowLanguageDialog=auto
UninstallDisplayName=SocietyLedger (demo)
UninstallDisplayIcon={app}\societyledger.exe
SetupLogging=yes
Compression=lzma2/max
SolidCompression=yes
CloseApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoProductName=SocietyLedger (demo)

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "ml"; MessagesFile: "compiler:Default.isl,ml.isl"

[Messages]
en.WelcomeLabel2=This installs SocietyLedger, a DEMO counter app with a fictional society and fictional data. It stands in for the society's own core-banking software in the Sahakari demo.%n%nIt runs only on this PC (http://127.0.0.1:7171) and writes members.csv + loans.csv to an export folder for the Sahakari Bridge.
ml.WelcomeLabel2=സൊസൈറ്റിലെഡ്ജർ (ഡെമോ, സാങ്കൽപ്പിക ഡാറ്റ) ഇൻസ്റ്റാൾ ചെയ്യും.%n%nThis installs SocietyLedger, a DEMO counter app with fictional data. It runs only on this PC and writes the export files for the Sahakari Bridge.

[CustomMessages]
en.FolderTitle=Export folder
en.FolderSub=Where SocietyLedger writes members.csv and loans.csv.
en.FolderDesc=Use the same folder when you install the Sahakari Bridge (LITE).
en.BadChars=The folder name contains characters that are not allowed (" & | < > ^ %%).
en.StartFailed=SocietyLedger was installed but its service did not start. See C:\ProgramData\SocietyLedger\logs.
en.OpenLedger=Open SocietyLedger (demo)
en.DeleteData=Also delete SocietyLedger's demo data (C:\ProgramData\SocietyLedger)?%n%nThe export folder is kept.
ml.FolderTitle=എക്സ്പോർട്ട് ഫോൾഡർ · Export folder
ml.FolderSub=members.csv, loans.csv എഴുതുന്ന ഫോൾഡർ. · Where SocietyLedger writes the export.
ml.FolderDesc=സഹകാരി ബ്രിഡ്ജ് (LITE) ഇൻസ്റ്റാൾ ചെയ്യുമ്പോൾ ഇതേ ഫോൾഡർ ഉപയോഗിക്കുക. · Use the same folder for the Sahakari Bridge.
ml.BadChars=അനുവദിക്കാത്ത അക്ഷരങ്ങൾ ഉണ്ട് (" & | < > ^ %%). · Characters not allowed.
ml.StartFailed=സേവനം തുടങ്ങിയില്ല. C:\ProgramData\SocietyLedger\logs കാണുക. · The service did not start; see the logs.
ml.OpenLedger=സൊസൈറ്റിലെഡ്ജർ തുറക്കുക · Open SocietyLedger (demo)
ml.DeleteData=ഡെമോ ഡാറ്റ (C:\ProgramData\SocietyLedger) കൂടി നീക്കം ചെയ്യണോ? · Also delete the demo data? The export folder is kept.

[Files]
Source: "{#SourceDir}\societyledger.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\WinSW-x64.exe"; DestDir: "{app}"; DestName: "SocietyLedgerService.exe"; Flags: ignoreversion
Source: "SocietyLedgerService.xml.tmpl"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion

[INI]
Filename: "{app}\SocietyLedger.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://127.0.0.1:7171"

[Icons]
Name: "{autodesktop}\SocietyLedger (demo)"; Filename: "{app}\SocietyLedger.url"; IconFilename: "{app}\societyledger.exe"
Name: "{autoprograms}\SocietyLedger (demo)"; Filename: "{app}\SocietyLedger.url"; IconFilename: "{app}\societyledger.exe"

[Run]
Filename: "http://127.0.0.1:7171"; Description: "{cm:OpenLedger}"; Flags: shellexec postinstall nowait skipifsilent

[UninstallRun]
Filename: "{app}\SocietyLedgerService.exe"; Parameters: "stopwait"; Flags: runhidden waituntilterminated; RunOnceId: "StopLedger"
Filename: "{app}\SocietyLedgerService.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveLedger"

[UninstallDelete]
Type: files; Name: "{app}\SocietyLedgerService.xml"
Type: files; Name: "{app}\SocietyLedger.url"
Type: dirifempty; Name: "{app}"

[Code]
const
  SID_SYSTEM = '*S-1-5-18';
  SID_ADMINS = '*S-1-5-32-544';
  SID_USERS = '*S-1-5-32-545';
  SID_NETWORKSERVICE = '*S-1-5-20';

var
  FolderPage: TInputDirWizardPage;

function DataDir: String;
begin
  Result := ExpandConstant('{commonappdata}\SocietyLedger');
end;

function ExportDir: String;
begin
  Result := RemoveBackslashUnlessRoot(Trim(FolderPage.Values[0]));
end;

function RunHidden(const Exe, Params: String): Integer;
var
  Code: Integer;
begin
  if not Exec(Exe, Params, '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Code := -1;
  Result := Code;
end;

function ServiceExists: Boolean;
begin
  Result := RunHidden(ExpandConstant('{sys}\sc.exe'), 'query SocietyLedgerDemo') = 0;
end;

procedure Icacls(const Params: String);
begin
  RunHidden(ExpandConstant('{sys}\icacls.exe'), Params);
end;

procedure InitializeWizard;
begin
  FolderPage := CreateInputDirPage(wpSelectDir, CustomMessage('FolderTitle'), CustomMessage('FolderSub'), CustomMessage('FolderDesc'), False, '');
  FolderPage.Add('');
  FolderPage.Values[0] := ExpandConstant('{param:folder|C:\SahakariExport}');
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  I: Integer;
  S: String;
begin
  Result := True;
  if CurPageID = FolderPage.ID then
  begin
    S := FolderPage.Values[0];
    for I := 1 to Length(S) do
      if Pos(S[I], '"&|<>^%') > 0 then
      begin
        MsgBox(CustomMessage('BadChars'), mbError, MB_OK);
        Result := False;
        Exit;
      end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if ServiceExists and FileExists(ExpandConstant('{app}\SocietyLedgerService.exe')) then
    RunHidden(ExpandConstant('{app}\SocietyLedgerService.exe'), 'stopwait');
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Xml: AnsiString;
  Text, Svc, Dir: String;
  NewFolder: Boolean;
begin
  if CurStep <> ssPostInstall then Exit;

  { SocietyLedger's own data: SYSTEM + Administrators full, NetworkService (the ledger) modify. }
  ForceDirectories(DataDir + '\logs');
  Icacls('"' + DataDir + '" /inheritance:r /grant:r ' + SID_SYSTEM + ':(OI)(CI)F ' + SID_ADMINS + ':(OI)(CI)F ' + SID_NETWORKSERVICE + ':(OI)(CI)M /C /Q');

  { Export folder: the ledger writes it. A folder we create is locked down (users may read);
    an existing one (e.g. the bridge was installed first) only gets the ledger's write access. }
  Dir := ExportDir;
  NewFolder := not DirExists(Dir);
  ForceDirectories(Dir);
  if NewFolder then
    Icacls('"' + Dir + '" /inheritance:r /grant:r ' + SID_SYSTEM + ':(OI)(CI)F ' + SID_ADMINS + ':(OI)(CI)F ' + SID_USERS + ':(OI)(CI)RX ' + SID_NETWORKSERVICE + ':(OI)(CI)M /C /Q')
  else
    Icacls('"' + Dir + '" /grant ' + SID_NETWORKSERVICE + ':(OI)(CI)M /C /Q');

  { Service definition with the chosen export folder. }
  if LoadStringFromFile(ExpandConstant('{app}\SocietyLedgerService.xml.tmpl'), Xml) then
  begin
    Text := String(Xml);
    StringChangeEx(Text, '@EXPORT_DIR@', Dir, True);
    SaveStringToFile(ExpandConstant('{app}\SocietyLedgerService.xml'), AnsiString(Text), False);
  end;

  Svc := ExpandConstant('{app}\SocietyLedgerService.exe');
  if not ServiceExists then RunHidden(Svc, 'install');
  if RunHidden(Svc, 'start') <> 0 then
    if not WizardSilent then MsgBox(CustomMessage('StartFailed'), mbInformation, MB_OK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and DirExists(DataDir) and (not UninstallSilent) then
    if MsgBox(CustomMessage('DeleteData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(DataDir, True, True, True);
end;
