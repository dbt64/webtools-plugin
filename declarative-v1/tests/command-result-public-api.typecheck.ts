import { defineCommand, type CaptureRegionResult, type FeatureTextResult } from '../node.mjs'
defineCommand(() => {})
defineCommand(async invocation => {
  const activeWin = await invocation.webtools.context.activeWindow()
  const activeTitle: string | undefined = activeWin?.title
  const remaining: number | null | undefined = invocation.getRemainingBudgetMs?.()
  const captured: CaptureRegionResult | undefined = await invocation.webtools.system?.captureRegion?.({ hidePluginWindow: false })
  if (captured?.status === 'captured') {
    await invocation.webtools.system?.releaseCapture?.(captured.captureId)
  }
  await invocation.webtools.system?.notify?.('OCR', 'done')
  await invocation.webtools.host?.redirect?.({ pluginId: 'dev.example.demo', featureId: 'main' })
  void [activeTitle, remaining]
  if (invocation.resultTarget !== 'super-panel') return
  const value: FeatureTextResult = { kind: 'text', text: 'bounded' }
  return value
})
// @ts-expect-error HTML is not a supported command result
defineCommand(() => ({ kind: 'html', html: '<b>no</b>' }))
