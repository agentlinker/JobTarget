fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/reminder_bridge.m");
        cc::Build::new()
            .file("src/reminder_bridge.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("jobtarget_reminders");
        println!("cargo:rustc-link-lib=framework=Foundation");
        println!("cargo:rustc-link-lib=framework=UserNotifications");
    }
    tauri_build::build();
}
