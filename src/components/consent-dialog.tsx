import { useEffect, useState } from 'react'
import { consentCopy, settleThirdPartyConsent, subscribeConsent } from '../lib/consent.ts'
import { Button } from './ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog.tsx'

export function ConsentDialog() {
  const [open, setOpen] = useState(false)

  useEffect(() => subscribeConsent(setOpen), [])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) settleThirdPartyConsent(false)
      }}
    >
      <DialogContent>
        <DialogTitle className="font-serif text-2xl tracking-tight">Send this audio?</DialogTitle>
        <DialogDescription className="mt-2 text-sm leading-relaxed text-ink">{consentCopy()}</DialogDescription>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => settleThirdPartyConsent(false)}>
            Keep it on this device
          </Button>
          <Button type="button" variant="clay" onClick={() => settleThirdPartyConsent(true)}>
            I agree, send it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
