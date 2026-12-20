object photo-upload
  is the button and the page where a member adds photos to an album
  uses image-store
  rule a photo never leaves the album its member chose
  value max-size 20 MB in src/upload/limits.ts
  code albums:src/upload/UploadPage.tsx UploadPage
  code albums:src/upload/resize.ts resizePhoto

  behaviour photo-appears-at-once
    when a member drops a photo on the album
    then the photo shows in the album before the upload ends
    and a bar shows how much of the upload is left
    because members leave the page when nothing moves
    proof test src/upload/upload.test.ts "shows the photo before the upload ends"
    state merged albums#41 2026-12-10
    origin session claude 7b2e91c0 2026-12-09

  behaviour too-large-photo
    when a member drops a photo larger than max-size
    then the album shows the photo's size and the limit
    and nothing is uploaded
    decision 2026-12-09 owner: show the limit, over: shrink the photo in silence
    proof check 2026-12-10 dropped a 31 MB photo on the album page
    state merged albums#41 2026-12-10
