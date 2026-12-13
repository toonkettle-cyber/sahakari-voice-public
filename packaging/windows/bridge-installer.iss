; Sahakari-Bridge-Setup.exe: installs Sahakari Bridge as the Windows service "SahakariBridge".
; Built by packaging/windows/build-windows.ps1 (npm run build:windows), which passes:
;   /DAppVersion=<package.json version>  /DCloudUrl=<SAHAKARI_CLOUD_URL>  /DSourceDir=<build dir>  /DOutputDir=<dist\windows>
;
; Wizard: language -> licence (proprietary, LICENSE) -> pairing code (+ advanced cloud address) -> tier -> export folder
; (LITE) or database file (STANDARD) -> Ready -> [pair once: sahakari-bridge.exe --pair] -> install ->
; folders + ACLs -> service install + start -> open the console http://127.0.0.1:7070.
; Silent install: Sahakari-Bridge-Setup.exe /SILENT /code=SKV-XXXX-XXXX [/cloud=https://...] [/tier=LITE|STANDARD] [/folder=C:\SahakariExport] [/db=C:\path\db.sqlite]

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef CloudUrl
  #define CloudUrl "https://sahakari.toonkettle.tech"
#endif
#ifndef SourceDir
  #define SourceDir "..\..\dist\windows\build"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\dist\windows"
#endif

[Setup]
AppId={{8E6B5C2A-4F1D-4B7E-9C3A-5D2E1F0A7B61}
AppName=Sahakari Bridge
AppVersion={#AppVersion}
AppVerName=Sahakari Bridge {#AppVersion}
AppPublisher=Sahakari Voice
DefaultDirName={autopf}\Sahakari Bridge
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=Sahakari-Bridge-Setup
LicenseFile=..\..\LICENSE
WizardStyle=modern
ShowLanguageDialog=yes
UninstallDisplayName=Sahakari Bridge
UninstallDisplayIcon={app}\sahakari-bridge.exe
SetupLogging=yes
Compression=lzma2/max
SolidCompression=yes
CloseApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoProductName=Sahakari Bridge

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "ml"; MessagesFile: "compiler:Default.isl,ml.isl"

[CustomMessages]
en.PairTitle=Pairing code
en.PairSub=Connect this PC to your society in the Sahakari cloud.
en.PairDesc=Type the pairing code from the Sahakari admin (it looks like SKV-XXXX-XXXX). It works once and for 24 hours.%n%nLeave the cloud address as it is unless you were told otherwise.
en.PairCode=Pairing code:
en.PairCloud=Advanced: cloud address
en.PairKeep=Leave the code empty to keep this PC's current pairing.
en.PairMissing=Please type the pairing code (SKV-XXXX-XXXX).
en.TierTitle=Where does the bridge run?
en.TierSub=Choose how this society is set up.
en.TierLite=LITE: install on this office PC, no hardware (reads the accounting software's export files)
en.TierStandard=STANDARD: Bridge Box (reads the society's database file)
en.FolderTitle=Export folder
en.FolderSub=The folder where the society software writes members.csv and loans.csv.
en.FolderDesc=The bridge only reads this folder; it never changes the files.
en.DbTitle=Society database
en.DbSub=The SQLite database the bridge reads (read-only).
en.DbLabel=Database file:
en.DbMissing=That database file does not exist.
en.BadChars=The value contains characters that are not allowed (" & | < > ^ %%).
en.Pairing=Connecting to the Sahakari cloud...
en.PairFailed=Pairing did not work:
en.StartFailed=The Sahakari Bridge service was installed but did not start. Open the status page or the log folder C:\ProgramData\Sahakari\logs for details.
en.OpenConsole=Open the Sahakari Bridge status page
en.DeleteData=Also delete C:\ProgramData\Sahakari (this PC's pairing, settings and logs)?%n%nThe society's own files are never deleted.
ml.PairTitle=ജോടിയാക്കൽ കോഡ് · Pairing code
ml.PairSub=ഈ കമ്പ്യൂട്ടറിനെ സഹകാരി ക്ലൗഡിലെ സംഘവുമായി ബന്ധിപ്പിക്കുക.
ml.PairDesc=സഹകാരി അഡ്മിൻ നൽകിയ കോഡ് നൽകുക (SKV-XXXX-XXXX). ഇത് ഒരു തവണ, 24 മണിക്കൂറിനുള്ളിൽ മാത്രം പ്രവർത്തിക്കും.%n%nType the pairing code from the Sahakari admin. Leave the cloud address as it is unless told otherwise.
ml.PairCode=ജോടിയാക്കൽ കോഡ് · Pairing code:
ml.PairCloud=ക്ലൗഡ് വിലാസം (വിദഗ്ധർക്ക്) · Advanced: cloud address
ml.PairKeep=നിലവിലെ ജോടിയാക്കൽ നിലനിർത്താൻ കോഡ് ഒഴിച്ചിടുക. · Leave empty to keep the current pairing.
ml.PairMissing=ജോടിയാക്കൽ കോഡ് നൽകുക (SKV-XXXX-XXXX). · Please type the pairing code.
ml.TierTitle=ബ്രിഡ്ജ് എവിടെ പ്രവർത്തിക്കും? · Where does the bridge run?
ml.TierSub=ഈ സംഘത്തിന്റെ സജ്ജീകരണം തിരഞ്ഞെടുക്കുക. · Choose how this society is set up.
ml.TierLite=LITE: ഈ ഓഫീസ് കമ്പ്യൂട്ടറിൽ, അധിക ഹാർഡ്‌വെയർ വേണ്ട · install on this office PC, no hardware
ml.TierStandard=STANDARD: ബ്രിഡ്ജ് ബോക്സ് · Bridge Box (reads the database file)
ml.FolderTitle=എക്സ്പോർട്ട് ഫോൾഡർ · Export folder
ml.FolderSub=സംഘത്തിന്റെ സോഫ്റ്റ്‌വെയർ members.csv, loans.csv എഴുതുന്ന ഫോൾഡർ.
ml.FolderDesc=ബ്രിഡ്ജ് ഈ ഫയലുകൾ വായിക്കുക മാത്രം ചെയ്യും, മാറ്റില്ല. · The bridge only reads this folder.
ml.DbTitle=സംഘത്തിന്റെ ഡാറ്റാബേസ് · Society database
ml.DbSub=ബ്രിഡ്ജ് വായിക്കുന്ന SQLite ഡാറ്റാബേസ് (വായിക്കാൻ മാത്രം).
ml.DbLabel=ഡാറ്റാബേസ് ഫയൽ · Database file:
ml.DbMissing=ഈ ഡാറ്റാബേസ് ഫയൽ ഇല്ല. · That database file does not exist.
ml.BadChars=അനുവദിക്കാത്ത അക്ഷരങ്ങൾ ഉണ്ട് (" & | < > ^ %%). · Characters not allowed.
ml.Pairing=സഹകാരി ക്ലൗഡുമായി ബന്ധിപ്പിക്കുന്നു... · Connecting to the Sahakari cloud...
ml.PairFailed=ജോടിയാക്കൽ നടന്നില്ല · Pairing did not work:
ml.StartFailed=സേവനം ഇൻസ്റ്റാൾ ചെയ്തു, പക്ഷേ തുടങ്ങിയില്ല. C:\ProgramData\Sahakari\logs കാണുക. · The service was installed but did not start; see the logs.
ml.OpenConsole=സഹകാരി ബ്രിഡ്ജ് സ്റ്റാറ്റസ് പേജ് തുറക്കുക · Open the status page
ml.DeleteData=C:\ProgramData\Sahakari (ജോടിയാക്കൽ, ക്രമീകരണങ്ങൾ, ലോഗുകൾ) കൂടി നീക്കം ചെയ്യണോ?%n%nAlso delete this PC's pairing, settings and logs? The society's own files are never deleted.

[Files]
Source: "{#SourceDir}\sahakari-bridge.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\office\*"; DestDir: "{app}\office"; Flags: ignoreversion recursesubdirs
Source: "{#SourceDir}\WinSW-x64.exe"; DestDir: "{app}"; DestName: "SahakariBridgeService.exe"; Flags: ignoreversion
Source: "SahakariBridgeService.xml"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion

[INI]
Filename: "{app}\Sahakari Bridge.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://127.0.0.1:7070"

[Icons]
Name: "{autodesktop}\Sahakari Bridge"; Filename: "{app}\Sahakari Bridge.url"; IconFilename: "{app}\sahakari-bridge.exe"
Name: "{autoprograms}\Sahakari Bridge"; Filename: "{app}\Sahakari Bridge.url"; IconFilename: "{app}\sahakari-bridge.exe"

[Run]
Filename: "http://127.0.0.1:7070"; Description: "{cm:OpenConsole}"; Flags: shellexec postinstall nowait skipifsilent

[UninstallRun]
Filename: "{app}\SahakariBridgeService.exe"; Parameters: "stopwait"; Flags: runhidden waituntilterminated; RunOnceId: "StopService"
Filename: "{app}\SahakariBridgeService.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveService"

[UninstallDelete]
Type: files; Name: "{app}\Sahakari Bridge.url"
Type: files; Name: "{app}\*.log"
Type: dirifempty; Name: "{app}"

[Code]
const
  SID_SYSTEM = '*S-1-5-18';
  SID_ADMINS = '*S-1-5-32-544';
  SID_LOCALSERVICE = '*S-1-5-19';

var
  PairPage: TInputQueryWizardPage;
  TierPage: TInputOptionWizardPage;
  FolderPage: TInputDirWizardPage;
  DbPage: TInputFileWizardPage;
  Paired: Boolean;
  KeepExisting: Boolean;

function DataDir: String;
begin
  Result := ExpandConstant('{commonappdata}\Sahakari');
end;

function ConfigFile: String;
begin
  Result := DataDir + '\bridge.json';
end;

function IsLite: Boolean;
begin
  Result := TierPage.SelectedValueIndex = 0;
end;

{ Values go on a cmd.exe command line: refuse anything that could break out of the quotes. }
function SafeArg(const S: String): Boolean;
var
  I: Integer;
begin
  Result := True;
  for I := 1 to Length(S) do
    if Pos(S[I], '"&|<>^%' + #13 + #10) > 0 then
    begin
      Result := False;
      Exit;
    end;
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
  Result := RunHidden(ExpandConstant('{sys}\sc.exe'), 'query SahakariBridge') = 0;
end;

procedure InitializeWizard;
begin
  PairPage := CreateInputQueryPage(wpLicense, CustomMessage('PairTitle'), CustomMessage('PairSub'), CustomMessage('PairDesc'));
  PairPage.Add(CustomMessage('PairCode'), False);
  PairPage.Add(CustomMessage('PairCloud'), False);
  PairPage.Values[0] := ExpandConstant('{param:code|}');
  PairPage.Values[1] := ExpandConstant('{param:cloud|{#CloudUrl}}');
  if FileExists(ConfigFile) then
    PairPage.SubCaptionLabel.Caption := CustomMessage('PairSub') + ' ' + CustomMessage('PairKeep');

  TierPage := CreateInputOptionPage(PairPage.ID, CustomMessage('TierTitle'), CustomMessage('TierSub'), '', True, False);
  TierPage.Add(CustomMessage('TierLite'));
  TierPage.Add(CustomMessage('TierStandard'));
  if UpperCase(ExpandConstant('{param:tier|LITE}')) = 'STANDARD' then
    TierPage.SelectedValueIndex := 1
  else
    TierPage.SelectedValueIndex := 0;

  FolderPage := CreateInputDirPage(TierPage.ID, CustomMessage('FolderTitle'), CustomMessage('FolderSub'), CustomMessage('FolderDesc'), False, '');
  FolderPage.Add('');
  FolderPage.Values[0] := ExpandConstant('{param:folder|C:\SahakariExport}');

  DbPage := CreateInputFilePage(FolderPage.ID, CustomMessage('DbTitle'), CustomMessage('DbSub'), '');
  DbPage.Add(CustomMessage('DbLabel'), 'SQLite database (*.sqlite;*.db)|*.sqlite;*.db|All files|*.*', '.sqlite');
  DbPage.Values[0] := ExpandConstant('{param:db|}');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if PageID = FolderPage.ID then Result := not IsLite;
  if PageID = DbPage.ID then Result := IsLite;
  { an existing pairing kept: tier and data source stay as they are }
  if KeepExisting and ((PageID = TierPage.ID) or (PageID = FolderPage.ID) or (PageID = DbPage.ID)) then Result := True;
end;

// Use the pairing code once: sahakari-bridge.exe --pair ... writes the temporary bridge.json.
function DoPair(var Err: String): Boolean;
var
  Exe, OutFile, Log, Params: String;
  Lines: TArrayOfString;
  I, Code: Integer;
begin
  Result := False;
  Err := '';
  if (not SafeArg(PairPage.Values[0])) or (not SafeArg(PairPage.Values[1])) or (not SafeArg(FolderPage.Values[0])) or (not SafeArg(DbPage.Values[0])) then
  begin
    Err := CustomMessage('BadChars');
    Exit;
  end;
  ExtractTemporaryFile('sahakari-bridge.exe');
  Exe := ExpandConstant('{tmp}\sahakari-bridge.exe');
  OutFile := ExpandConstant('{tmp}\bridge.json');
  Log := ExpandConstant('{tmp}\pair.txt');
  Params := '--pair "' + Trim(PairPage.Values[0]) + '" --cloud "' + Trim(PairPage.Values[1]) + '" --out "' + OutFile + '"';
  if IsLite then
    Params := Params + ' --tier LITE --adapter csv --export-folder "' + RemoveBackslashUnlessRoot(FolderPage.Values[0]) + '"'
  else
    Params := Params + ' --tier STANDARD --adapter sqlview --db-path "' + DbPage.Values[0] + '"';
  Code := RunHidden(ExpandConstant('{cmd}'), '/S /C ""' + Exe + '" ' + Params + ' > "' + Log + '" 2>&1"');
  if (Code = 0) and FileExists(OutFile) then
  begin
    Result := True;
    Exit;
  end;
  if LoadStringsFromFile(Log, Lines) then
    for I := 0 to GetArrayLength(Lines) - 1 do
      Err := Err + Lines[I] + #13#10;
  if Err = '' then Err := 'exit code ' + IntToStr(Code);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Err: String;
begin
  Result := True;
  if CurPageID = PairPage.ID then
  begin
    KeepExisting := (Trim(PairPage.Values[0]) = '') and FileExists(ConfigFile);
    if (Trim(PairPage.Values[0]) = '') and (not KeepExisting) then
    begin
      MsgBox(CustomMessage('PairMissing'), mbError, MB_OK);
      Result := False;
    end;
  end
  else if (CurPageID = DbPage.ID) and (not FileExists(DbPage.Values[0])) then
  begin
    MsgBox(CustomMessage('DbMissing'), mbError, MB_OK);
    Result := False;
  end
  else if (CurPageID = wpReady) and (not KeepExisting) and (not Paired) then
  begin
    WizardForm.StatusLabel.Caption := CustomMessage('Pairing');
    Paired := DoPair(Err);
    if not Paired then
    begin
      MsgBox(CustomMessage('PairFailed') + #13#10#13#10 + Err, mbError, MB_OK);
      Result := False;
    end;
  end;
end;

{ Silent installs skip NextButtonClick: pair here instead. Also stop the running service on upgrade. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Err: String;
begin
  Result := '';
  if (not KeepExisting) and (not Paired) then
  begin
    if Trim(PairPage.Values[0]) = '' then
    begin
      if FileExists(ConfigFile) then KeepExisting := True
      else Result := CustomMessage('PairMissing');
    end
    else
    begin
      Paired := DoPair(Err);
      if not Paired then Result := CustomMessage('PairFailed') + ' ' + Err;
    end;
  end;
  if (Result = '') and ServiceExists and FileExists(ExpandConstant('{app}\SahakariBridgeService.exe')) then
    RunHidden(ExpandConstant('{app}\SahakariBridgeService.exe'), 'stopwait');
end;

procedure Icacls(const Params: String);
begin
  RunHidden(ExpandConstant('{sys}\icacls.exe'), Params);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Svc, Folder: String;
begin
  if CurStep <> ssPostInstall then Exit;

  { C:\ProgramData\Sahakari: SYSTEM + Administrators full, LocalService read; no one else.
    LocalService may write only logs, state (console re-pair) and its export copy. }
  ForceDirectories(DataDir + '\logs');
  ForceDirectories(DataDir + '\state');
  ForceDirectories(DataDir + '\bridge-copy');
  if Paired then
    FileCopy(ExpandConstant('{tmp}\bridge.json'), ConfigFile, False);
  Icacls('"' + DataDir + '" /inheritance:r /grant:r ' + SID_SYSTEM + ':(OI)(CI)F ' + SID_ADMINS + ':(OI)(CI)F ' + SID_LOCALSERVICE + ':(OI)(CI)RX /C /Q');
  Icacls('"' + DataDir + '\logs" /grant ' + SID_LOCALSERVICE + ':(OI)(CI)M /C /Q');
  Icacls('"' + DataDir + '\state" /grant ' + SID_LOCALSERVICE + ':(OI)(CI)M /C /Q');
  Icacls('"' + DataDir + '\bridge-copy" /grant ' + SID_LOCALSERVICE + ':(OI)(CI)M /C /Q');

  { the society's data: read access for the service account only (never write) }
  if Paired and IsLite then
  begin
    Folder := RemoveBackslashUnlessRoot(FolderPage.Values[0]);
    ForceDirectories(Folder);
    Icacls('"' + Folder + '" /grant ' + SID_LOCALSERVICE + ':(OI)(CI)RX /C /Q');
  end;
  if Paired and (not IsLite) then
    Icacls('"' + ExtractFileDir(DbPage.Values[0]) + '" /grant ' + SID_LOCALSERVICE + ':(OI)(CI)RX /C /Q');

  Svc := ExpandConstant('{app}\SahakariBridgeService.exe');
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
