import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Settings as SettingsIcon, RefreshCw, Trash2, FileArchive, Download, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { open as openFileDialog } from '@tauri-apps/plugin-dialog'
import { invoke } from '@/lib/tauri'
import { withInstallBlock } from '@/lib/install'
import { toast } from '@/components/ui/sonner'
import { useBotStore } from '@/stores/botStore'
import { useConfigStore } from '@/stores/configStore'
import type { AppConfig, BotInfo, BotSettings } from '@/types'
import { ManifestField } from '@/components/ManifestField'
import { BotChoiceGrid } from '@/components/BotChoice'
import { isNativeBot } from '@/lib/nativeBots'
import {
  applyChoice,
  choiceName,
  currentChoice,
  useEpsilonStatus,
  type BotChoice,
  type Mode,
} from '@/lib/nativeModel'

export function Bots() {
  const { t } = useTranslation()
  const list = useBotStore((s) => s.list)
  const setList = useBotStore((s) => s.setList)
  const config = useConfigStore((s) => s.config)
  const epsilon = useEpsilonStatus()
  const setConfig = useConfigStore((s) => s.setConfig)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [installingEnv, setInstallingEnv] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    try {
      const [bots, cfg] = await Promise.all([
        invoke<BotInfo[]>('list_bots'),
        invoke<AppConfig>('get_config'),
      ])
      setList(bots)
      setConfig(cfg)
    } catch {
      /* notify event will surface */
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Mount-time load; refresh() flips loading/list state internally.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (list.length === 0) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pick = async (mode: Mode, choice: BotChoice) => {
    if (!config) return
    const prev = config
    // Optimistic: the radio moves at once; a failure puts it back.
    setConfig({ ...config, bot: applyChoice(config.bot, mode, choice) })
    try {
      await invoke('set_active_bot', {
        mode,
        name: choiceName(choice, mode),
        model: choice.kind === 'native' ? choice.model : null,
      })
      toast.success(
        t('bots.choice.saved', { mode: mode.toUpperCase(), bot: choiceLabel(choice) }),
        { description: t('bots.choice.next_game') },
      )
    } catch (e) {
      setConfig(prev)
      // set_active_bot rejects (e.g. env not installed) without a toast.
      toast.error(t('bots.activate_failed'), { description: String(e) })
    }
  }

  function choiceLabel(choice: BotChoice): string {
    if (choice.kind === 'native') {
      return choice.model === 'epsilon' ? 'Epsilon-Prism' : t('bots.choice.classic_title')
    }
    if (choice.kind === 'none') return t('bots.choice.none_title')
    const b = list.find((x) => x.name === choice.name)
    return b?.manifest?.bot.display ?? choice.name
  }

  // Build a bot's Python environment (uv sync) on demand. This is the only
  // path that works for a bot dropped straight into the bots directory with a
  // pyproject.toml but no manifest.toml: choosing a bot is gated on env
  // readiness, game-start sync needs it chosen first, and the drawer's
  // "Reinstall environment" button is reachable only via Configure
  // (manifest-gated). sync_bot_deps emits its own success/failure notify
  // toasts, so we don't double-report here.
  const installEnv = async (name: string) => {
    setInstallingEnv(name)
    try {
      await withInstallBlock(() => invoke('sync_bot_deps', { name, force: false }))
      await refresh()
    } catch {
      /* backend emits a `bot-sync-<name>` error toast */
    } finally {
      setInstallingEnv(null)
    }
  }

  const external = list.filter((b) => !isNativeBot(b.name))
  // Folded by default; open when there is something in it, or once the user
  // opens it. `null` = no explicit toggle yet.
  const [advancedOpen, setAdvancedOpen] = useState<boolean | null>(null)
  const showAdvanced = advancedOpen ?? external.length > 0
  const choices: Record<Mode, BotChoice> = {
    '4p': currentChoice(config?.bot, '4p'),
    '3p': currentChoice(config?.bot, '3p'),
  }

  return (
    <div className="p-6 flex flex-col gap-4">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('bots.title')}</h1>
        <Button variant="outline" size="sm" onClick={refresh} disabled={loading} className="gap-1.5">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {t('common.refresh')}
        </Button>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{t('bots.choice.title')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">{t('bots.choice.desc')}</p>
          <BotChoiceGrid
            value={choices}
            onChange={(mode, next) => void pick(mode, next)}
            bots={list.length > 0 ? list : null}
            epsilon={epsilon}
            disabled={!config}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <button
            type="button"
            onClick={() => setAdvancedOpen(!showAdvanced)}
            aria-expanded={showAdvanced}
            className="flex items-center gap-1.5 text-left"
          >
            <ChevronRight
              className={`h-4 w-4 transition-transform ${showAdvanced ? 'rotate-90' : ''}`}
            />
            <CardTitle>{t('bots.external.title')}</CardTitle>
            {external.length > 0 && (
              <Badge variant="secondary">{external.length}</Badge>
            )}
          </button>
          {showAdvanced && (
            <div className="flex gap-2">
              <InstallFromGithubDialog onInstalled={refresh} />
              <InstallFromZipDialog onInstalled={refresh} />
            </div>
          )}
        </CardHeader>
        {showAdvanced && (
          <CardContent className="grid gap-3">
            <p className="text-sm text-muted-foreground">{t('bots.external.desc')}</p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('bots.table_name')}</TableHead>
                  <TableHead>{t('bots.table_version')}</TableHead>
                  <TableHead>{t('bots.external.modes')}</TableHead>
                  <TableHead className="text-right">{t('bots.table_actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {external.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      {loading ? t('bots.loading') : t('bots.external.empty')}
                    </TableCell>
                  </TableRow>
                ) : external.map((bot) => {
                  const inUse = (['4p', '3p'] as const).filter(
                    (m) => choiceName(choices[m], m) === bot.name,
                  )
                  return (
                    <TableRow key={bot.name}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{bot.manifest?.bot.display ?? bot.name}</span>
                          <span className="text-xs text-muted-foreground font-mono">{bot.dir}</span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{bot.manifest?.bot.version ?? '—'}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {(bot.manifest?.bot.supported_modes ?? ['4p']).map((m) => (
                            <Badge
                              key={m}
                              variant={inUse.includes(m as Mode) ? 'default' : 'outline'}
                              title={inUse.includes(m as Mode) ? t('bots.external.in_use') : undefined}
                            >
                              {m.toUpperCase()}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {bot.has_pyproject && !bot.env_ready && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void installEnv(bot.name)}
                              disabled={installingEnv !== null}
                              title={t('bots.install_env_tooltip')}
                              className="gap-1.5"
                            >
                              <Download className={`h-4 w-4 ${installingEnv === bot.name ? 'animate-pulse' : ''}`} />
                              {installingEnv === bot.name ? t('bots.installing_env') : t('bots.install_env')}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditing(bot.name)}
                            disabled={!bot.manifest}
                            className="gap-1.5"
                          >
                            <SettingsIcon className="h-4 w-4" />
                            {t('bots.configure_btn')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleting(bot.name)}
                            disabled={inUse.length > 0}
                            title={inUse.length > 0 ? t('bots.delete_tooltip_active') : t('common.delete')}
                            className="gap-1.5 text-red-400 hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        )}
      </Card>

      {editing && (
        <BotSettingsDrawer
          name={editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          onEnvChanged={refresh}
        />
      )}

      {deleting && (
        <DeleteBotDialog
          name={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={refresh}
        />
      )}
    </div>
  )
}

function DeleteBotDialog({
  name, onClose, onDeleted,
}: {
  name: string
  onClose: () => void
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      await invoke('delete_bot', { name })
      onClose()
      onDeleted()
    } catch (e) {
      setErr(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('bots.delete_title', { name })}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {t('bots.delete_desc_pre')}
          <span className="font-mono">{name}</span>
          {t('bots.delete_desc_post')}
        </p>
        {err && <span className="text-sm text-red-400 [overflow-wrap:anywhere]">{err}</span>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>
            {busy ? t('common.deleting') : t('common.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function InstallFromGithubDialog({ onInstalled }: { onInstalled: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [repo, setRepo] = useState('')
  const [name, setName] = useState('')
  const [glob, setGlob] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      await withInstallBlock(() =>
        invoke('install_bot_from_github', {
          repo,
          assetGlob: glob || undefined,
          name: name || undefined,
        }),
      )
      setOpen(false)
      setRepo('')
      setName('')
      setGlob('')
      onInstalled()
    } catch (e) {
      setErr(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <Plus className="h-4 w-4" />
          {t('bots.install_btn')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('bots.install_title')}</DialogTitle>
        </DialogHeader>
        <div className="grid min-w-0 gap-4 py-2">
          <div className="grid gap-1.5">
            <Label>{t('bots.install_repo')}</Label>
            <Input
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder={t('bots.install_repo_placeholder')}
            />
            <span className="text-xs text-muted-foreground">
              {t('bots.install_repo_hint_pre')}
              <span className="font-mono">owner/name</span>
              {t('bots.install_repo_hint_mid')}
              <span className="font-mono">https://github.com/owner/name</span>
              {t('bots.install_repo_hint_post')}
            </span>
          </div>
          <div className="grid gap-1.5">
            <Label>{t('bots.install_glob')}</Label>
            <Input value={glob} onChange={(e) => setGlob(e.target.value)} placeholder="*-linux.zip" />
          </div>
          <div className="grid gap-1.5">
            <Label>{t('bots.install_local_name')}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mortal" />
          </div>
          {err && (
            <span className="text-sm text-red-400 [overflow-wrap:anywhere]">{err}</span>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          <Button onClick={submit} disabled={busy || !repo}>
            {busy ? t('common.installing') : t('common.install')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function InstallFromZipDialog({ onInstalled }: { onInstalled: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [zipPath, setZipPath] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const browse = async () => {
    setErr(null)
    try {
      const picked = await openFileDialog({
        multiple: false,
        directory: false,
        filters: [{ name: 'Zip archive', extensions: ['zip'] }],
      })
      if (typeof picked === 'string') setZipPath(picked)
    } catch (e) {
      setErr(String(e))
    }
  }

  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      await withInstallBlock(() =>
        invoke('install_bot_from_zip', {
          zipPath,
          name: name || undefined,
        }),
      )
      setOpen(false)
      setZipPath('')
      setName('')
      onInstalled()
    } catch (e) {
      setErr(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1.5">
          <FileArchive className="h-4 w-4" />
          {t('bots.install_zip_btn')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('bots.install_zip_title')}</DialogTitle>
        </DialogHeader>
        <div className="grid min-w-0 gap-4 py-2">
          <div className="grid gap-1.5">
            <Label>{t('bots.install_zip_path')}</Label>
            <div className="flex gap-2">
              <Input
                value={zipPath}
                onChange={(e) => setZipPath(e.target.value)}
                placeholder={t('bots.install_zip_path_placeholder')}
              />
              <Button variant="outline" onClick={browse} className="shrink-0">
                {t('bots.install_zip_browse')}
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">
              {t('bots.install_zip_path_hint')}
            </span>
          </div>
          <div className="grid gap-1.5">
            <Label>{t('bots.install_local_name')}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mortal" />
          </div>
          {err && (
            <span className="text-sm text-red-400 [overflow-wrap:anywhere]">{err}</span>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          <Button onClick={submit} disabled={busy || !zipPath}>
            {busy ? t('common.installing') : t('common.install')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BotSettingsDrawer({ name, open, onOpenChange, onEnvChanged }: { name: string; open: boolean; onOpenChange: (open: boolean) => void; onEnvChanged: () => void }) {
  const { t } = useTranslation()
  const [data, setData] = useState<BotSettings | null>(null)
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)
  const [resyncing, setResyncing] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    invoke<BotSettings>('get_bot_settings', { name })
      .then((s) => {
        setData(s)
        setValues(s.values)
      })
      .catch((e) => setErr(String(e)))
  }, [name, open])

  const save = async () => {
    setSaving(true)
    setErr(null)
    try {
      await invoke('update_bot_settings', { name, values })
      onOpenChange(false)
    } catch (e) {
      setErr(String(e))
    } finally {
      setSaving(false)
    }
  }

  const reinstallEnv = async () => {
    setResyncing(true)
    setErr(null)
    try {
      await withInstallBlock(() => invoke('sync_bot_deps', { name, force: true }))
      // Re-list bots so `env_ready` reflects the freshly-synced env and the
      // activation switch becomes enabled without a manual refresh.
      onEnvChanged()
    } catch (e) {
      setErr(String(e))
    } finally {
      setResyncing(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-4 overflow-y-auto p-4 sm:max-w-md">
        <SheetHeader className="p-0">
          <SheetTitle>{data?.manifest.bot.display ?? name}</SheetTitle>
          <SheetDescription>{data?.manifest.bot.description}</SheetDescription>
        </SheetHeader>

        {!data ? (
          <div className="text-muted-foreground text-sm">{t('bots.drawer_loading')}</div>
        ) : (
          <div className="grid gap-4">
            {Object.entries(data.manifest.settings).map(([key, spec]) => (
              <ManifestField
                key={key}
                fieldKey={key}
                spec={spec}
                value={values[key] ?? spec.default}
                onChange={(v) => setValues({ ...values, [key]: v })}
              />
            ))}
          </div>
        )}

        {err && <span className="text-sm text-red-400 [overflow-wrap:anywhere]">{err}</span>}

        <div className="flex justify-between gap-2 mt-auto pt-2 border-t border-border">
          <Button
            variant="outline"
            onClick={reinstallEnv}
            disabled={saving || resyncing}
            title={t('bots.drawer_reinstall_tooltip')}
          >
            {resyncing ? t('bots.drawer_reinstalling') : t('bots.drawer_reinstall')}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button onClick={save} disabled={saving || resyncing || !data}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}


