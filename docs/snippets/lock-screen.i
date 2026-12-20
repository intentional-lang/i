object lock-screen
  is the screen of the locked wallet app
  code wallet:src/ui/Unlock.tsx useDeviceUnlock

  behaviour asks-without-a-tap
    when the lock screen shows
    and unlock with a face or a finger is on
    then the phone asks for the face or the finger with no tap
    because the user expects the app to ask by itself
    decision 2026-12-16 owner: refused a button to start the unlock
    proof test e2e/unlock.e2e.ts "asks the phone once with no tap"
    state merged wallet#33 2026-12-16
