object photo-upload
  is the button and the page where a member adds photos to an album
  uses image-store
  uses billing/plan-limits
  rule a photo never leaves the album its member chose
  value max-size 20 MB in albums:src/upload/limits.ts
  value retry-after 60 seconds in env RETRY_AFTER, chosen by claude
  value free-albums 3 in database plans
  decision 2026-12-09 owner: open, should members upload videos
    answer: no, photos only for now
  decision 2026-12-08 owner: approved the whole upload proposal of 2026-12-08
  note the resize runs on the member's phone before the upload starts
  code albums:src/upload/UploadPage.tsx UploadPage
  code albums:src/upload/resize.ts resizePhoto
  code database plans free

  behaviour photo-appears-at-once
    when a member drops a photo on the album
    or a member picks a photo from the phone's gallery
    then the photo shows in the album before the upload ends
    and a bar shows how much of the upload is left
    because members leave the page when nothing moves
    proof test albums:src/upload/upload.test.ts "shows the photo before the upload ends"
    state deployed albums#41 albums@4f2a9c1 2026-12-10
    origin session 7b2e91c0 2026-12-09

  behaviour too-large-photo
    when a member drops a photo larger than max-size
    then the album shows the photo's size and the limit
    and nothing is uploaded
    decision 2026-12-09 owner: show the limit, over: shrink the photo in silence
    decision 2026-12-09 owner: refused an upload that stops at 90 percent
    proof check 2026-12-10 dropped a 31 MB photo on the album page
    proof none on iPhone: no device was at hand
    state merged albums#41 2026-12-10
    origin commit albums@975cc50c 2026-12-15

  behaviour share-link
    when a member shares an album
    then the friend opens it without an account
    proof none not built yet
    state waiting owner: choose how long a link stays valid

  task 2026-12-11 moved 3,000 photos to the new store; old links redirect albums@4f2a9c1
    proof check 2026-12-11 opened 20 old links and each one redirected

object image-store-account
  is the storage account that keeps the photos
  code none
  setting monthly spending cap 25 dollars
  decision 2026-12-01 vendor: the free plan stops at 10 GB
  decision 2026-12-17 owner: keep the old bucket for a month, from albums@1dc3cda
