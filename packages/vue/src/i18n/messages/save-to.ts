import { params } from '@nanostores/i18n'

/** Copy for saving a document from this device to the storage bucket. */
export const saveToMessageDefaults = {
  heading: 'Save to storage',
  description: 'Keep this design in your storage bucket, in sync across your devices.',
  where: 'Location',
  action: 'Save',
  name: 'Name',
  offlineHeading: 'You’re offline',
  offlineDescription:
    'Connect to the internet to save to your bucket. Nothing has changed on this device.',
  failedHeading: 'Couldn’t save',
  failedDescription: 'Your storage didn’t accept the file. Try again in a moment.',
  uploading: params('Uploading… {sent} of {total}'),
  note: 'The saved copy opens in this tab and saves as you work. The file on this device stays as it is.'
}
