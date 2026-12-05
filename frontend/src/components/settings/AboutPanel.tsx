import { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { YuzuIcon } from '@/components/BrandLogo'
import { useTranslation } from 'react-i18next'
import { getVersion } from '@tauri-apps/api/app'
import { Button } from '@/components/ui/button'
import { HAS_TAURI, invoke } from '@/lib/tauri'

/** The About tab: who we are, the version, and the log folder. */
export function AboutPanel() {
  const { t } = useTranslation()
  const [version, setVersion] = useState('—')
  useEffect(() => {
    if (!HAS_TAURI) return
    getVersion().then(setVersion).catch(() => {})
  }, [])
  return (
    <div className="flex flex-col items-center gap-6 py-10">
      <YuzuIcon className="h-24" />
      <div className="text-center">
        <div className="text-2xl font-semibold tracking-tight">Yuzu</div>
        <div className="font-mono text-sm text-muted-foreground">v{version}</div>
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => void invoke('open_log_folder', { session: null }).catch(() => {})}
        >
          <FolderOpen className="h-4 w-4" />
          {t('overview.log_session')}
        </Button>
      </div>
      <div className="text-xs text-muted-foreground">
        Yuzu · Apache-2.0
      </div>
    </div>
  )
}
