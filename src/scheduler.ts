import cron from 'node-cron'
import { IMessageSDK } from '@photon-ai/imessage-kit'
import { findItemsToRelease, updateItem } from './db.js'
import { generateReleaseMessage } from './prompts.js'

let schedulerTask: cron.ScheduledTask | null = null

export function startScheduler(sdk: IMessageSDK): void {
  console.log('⏰ Starting release scheduler (checks every minute)...')

  // Run every minute
  schedulerTask = cron.schedule('* * * * *', async () => {
    try {
      const itemsToRelease = await findItemsToRelease()

      if (itemsToRelease.length > 0) {
        console.log(`🔓 Found ${itemsToRelease.length} item(s) ready for release`)
      }

      for (const item of itemsToRelease) {
        try {
          // Generate and send the release message
          const message = generateReleaseMessage(
            item.product_name || 'your item',
            item.product_url
          )

          console.log(`📤 Releasing to ${item.phone_number}: ${item.product_name}`)
          await sdk.send(item.phone_number, message)

          // Mark as awaiting outcome (waiting for YES/NO response)
          await updateItem(item.id, { status: 'AWAITING_OUTCOME' })
          console.log(`✅ Released (awaiting outcome): ${item.id}`)

        } catch (error) {
          console.error(`❌ Failed to release item ${item.id}:`, error)
          // Don't mark as released - will retry next minute
        }
      }
    } catch (error) {
      console.error('❌ Scheduler error:', error)
    }
  })

  schedulerTask.start()
}

export function stopScheduler(): void {
  if (schedulerTask) {
    schedulerTask.stop()
    schedulerTask = null
    console.log('⏰ Scheduler stopped')
  }
}
