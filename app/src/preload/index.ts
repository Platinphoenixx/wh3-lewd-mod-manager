import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api } from '@shared/api'

const api: Api = {
  getCatalog: () => ipcRenderer.invoke('catalog:get'),
  refreshCatalog: (generatedAt: string) => ipcRenderer.invoke('catalog:refresh', generatedAt),
  scanGame: () => ipcRenderer.invoke('game:scan'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  winMinimize: () => ipcRenderer.invoke('win:minimize'),
  winToggleMax: () => ipcRenderer.invoke('win:toggleMax'),
  winClose: () => ipcRenderer.invoke('win:close'),
  winIsMax: () => ipcRenderer.invoke('win:isMax'),
  onWinMax: (cb) => { const on = (_e: unknown, max: boolean) => cb(max); ipcRenderer.on('win:max', on); return () => ipcRenderer.removeListener('win:max', on) },
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  saveProfile: (p) => ipcRenderer.invoke('profiles:save', p),
  deleteProfile: (id) => ipcRenderer.invoke('profiles:delete', id),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  translations: () => ipcRenderer.invoke('i18n:list'),
  translation: (language, fresh) => ipcRenderer.invoke('i18n:get', language, fresh),
  translationDraft: (language) => ipcRenderer.invoke('i18n:draft', language),
  saveTranslationDraft: (language, strings) => ipcRenderer.invoke('i18n:saveDraft', language, strings),
  sendTranslation: (t) => ipcRenderer.invoke('relay:translation', t),
  sentTranslation: (id) => ipcRenderer.invoke('relay:getTranslation', id),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  localFiles: (force) => ipcRenderer.invoke('local:files', force),
  installLocal: (items) => ipcRenderer.invoke('local:install', items),
  listRules: () => ipcRenderer.invoke('rules:list'),
  saveRules: (r) => ipcRenderer.invoke('rules:save', r),
  listContributions: () => ipcRenderer.invoke('contributions:list'),
  addContribution: (c) => ipcRenderer.invoke('contributions:add', c),
  packConflicts: (paths) => ipcRenderer.invoke('packs:conflicts', paths),
  launchGame: (paths, snapshot) => ipcRenderer.invoke('game:launch', paths, snapshot),
  lastLaunch: () => ipcRenderer.invoke('game:lastLaunch'),
  protonInfo: () => ipcRenderer.invoke('game:proton'),
  onGameExited: (cb) => {
    const listener = (_e: unknown, p: Parameters<typeof cb>[0]) => cb(p)
    ipcRenderer.on('game:exited', listener)
    return () => ipcRenderer.removeListener('game:exited', listener)
  },
  appVersion: () => ipcRenderer.invoke('app:version'),
  appBuild: () => ipcRenderer.invoke('app:build'),
  saveTextFile: (name, text) => ipcRenderer.invoke('dialog:saveText', name, text),
  homeDir: () => ipcRenderer.invoke('app:home'),
  sendReport: (r) => ipcRenderer.invoke('relay:report', r),
  sendContribution: (c) => ipcRenderer.invoke('relay:contribution', c),
  sendSetup: (s, o) => ipcRenderer.invoke('relay:setup', s, o),
  statsNote: (n) => ipcRenderer.invoke('stats:note', n),
  statsDaily: (i) => ipcRenderer.invoke('stats:daily', i),
  statsLog: () => ipcRenderer.invoke('stats:log'),
  statsForget: () => ipcRenderer.invoke('stats:forget'),
  statsDrop: () => ipcRenderer.invoke('stats:drop'),
  statsPublic: () => ipcRenderer.invoke('stats:public'),
  maintainerStatus: () => ipcRenderer.invoke('maint:status'),
  setMaintainerToken: (t) => ipcRenderer.invoke('maint:setToken', t),
  clearMaintainerToken: () => ipcRenderer.invoke('maint:clear'),
  reviewList: () => ipcRenderer.invoke('maint:list'),
  reviewAccept: (n) => ipcRenderer.invoke('maint:accept', n),
  reviewReject: (n, reason) => ipcRenderer.invoke('maint:reject', n, reason),
  reviewFlag: (n, decision, answer) => ipcRenderer.invoke('maint:flag', n, decision, answer),
  sendFlag: (f) => ipcRenderer.invoke('relay:flag', f),
  inviteAuthor: (names) => ipcRenderer.invoke('maint:inviteAuthor', names),
  listAuthorKeys: () => ipcRenderer.invoke('maint:authorKeys'),
  revokeAuthor: (n) => ipcRenderer.invoke('maint:revokeAuthor', n),
  addAuthorNames: (n, names) => ipcRenderer.invoke('maint:addAuthorNames', n, names),
  authorStatus: () => ipcRenderer.invoke('author:status'),
  setAuthorKey: (k) => ipcRenderer.invoke('author:setKey', k),
  clearAuthorKey: () => ipcRenderer.invoke('author:clear'),
  authorClaim: (names) => ipcRenderer.invoke('author:claim', names),
  authorClaimCheck: () => ipcRenderer.invoke('author:claimCheck'),
  authorEdit: (mod, ops, note) => ipcRenderer.invoke('author:edit', mod, ops, note),
  authorProfile: (profile) => ipcRenderer.invoke('author:profile', profile),
  authorPlayset: (preset, ops, note) => ipcRenderer.invoke('author:playset', preset, ops, note),
  authorWaiting: () => ipcRenderer.invoke('author:waiting'),
  authorDecide: (issue, action, answer) => ipcRenderer.invoke('author:decide', issue, action, answer),
  gameSettings: () => ipcRenderer.invoke('game:settings'),
  setGameSettings: (changes) => ipcRenderer.invoke('game:setSettings', changes),
  sendHint: (t) => ipcRenderer.invoke('relay:hint', t),
  voteHint: (v) => ipcRenderer.invoke('relay:hintVote', v),
  editHint: (t) => ipcRenderer.invoke('relay:hintEdit', t),
  listHints: () => ipcRenderer.invoke('hints:list'),
  saveHints: (list) => ipcRenderer.invoke('hints:save', list),
  sendVote: (v) => ipcRenderer.invoke('relay:vote', v),
  editSetup: (s) => ipcRenderer.invoke('relay:setupEdit', s),
  sendUse: (setup) => ipcRenderer.invoke('relay:use', setup),
  listShared: () => ipcRenderer.invoke('shared:list'),
  saveShared: (list) => ipcRenderer.invoke('shared:save', list),
  contributionStatus: (urls) => ipcRenderer.invoke('contrib:status', urls),
  newsSeen: () => ipcRenderer.invoke('news:seen'),
  saveNewsSeen: (seen) => ipcRenderer.invoke('news:save', seen),
  appUpdate: () => ipcRenderer.invoke('app:update'),
  autoUpdate: () => ipcRenderer.invoke('update:auto'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateReady: (cb) => {
    const f = (_e: unknown, u: { version: string }) => cb(u)
    ipcRenderer.on('update:ready', f)
    return () => { ipcRenderer.removeListener('update:ready', f) }
  },
  subscribeWorkshop: (ids) => ipcRenderer.invoke('steam:subscribe', ids),
  installFromFile: (modId, fix) => ipcRenderer.invoke('install:file', modId, fix),
  installFromLoversLab: (url, modId, hints) => ipcRenderer.invoke('install:loverslab', url, modId, hints),
  installFromNexus: (url, modId, hints) => ipcRenderer.invoke('install:nexus', url, modId, hints),
  backupPacks: (paths) => ipcRenderer.invoke('install:backup', paths),
  packFacts: (paths) => ipcRenderer.invoke('packs:facts', paths),
  installPaths: (paths) => ipcRenderer.invoke('install:paths', paths),
  pathForFile: (file) => webUtils.getPathForFile(file),
  workshopDetails: (ids) => ipcRenderer.invoke('steam:details', ids),
  importSources: () => ipcRenderer.invoke('import:sources'),
  importTwmods: () => ipcRenderer.invoke('import:twmods'),
  scriptReport: () => ipcRenderer.invoke('game:scriptReport'),
  installQueueFromLoversLab: (jobs) => ipcRenderer.invoke('install:loverslabQueue', jobs),
  onQueueProgress: (cb) => {
    const listener = (_e: unknown, p: Parameters<typeof cb>[0]) => cb(p)
    ipcRenderer.on('install:queue', listener)
    return () => ipcRenderer.removeListener('install:queue', listener)
  },
  onSteamProgress: (cb) => {
    const listener = (_e: unknown, p: Parameters<typeof cb>[0]) => cb(p)
    ipcRenderer.on('steam:progress', listener)
    return () => ipcRenderer.removeListener('steam:progress', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
