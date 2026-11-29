// Hook latihan: balik isPremium() jadi true + kirim pesan ke listener (frida CLI).
Java.perform(function() {
    var MainActivity = Java.use("com.muse.fridatest.MainActivity");
    MainActivity.isPremium.implementation = function() {
        send("hook fired: isPremium() -> true");
        return true;
    };
    send("hook installed: MainActivity.isPremium");
});
