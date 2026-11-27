fn main() {
    // The installer ships the web clipper (bundle.resources), so build it first.
    println!("cargo:rerun-if-changed=../browser-extension/src");
    println!("cargo:rerun-if-changed=../browser-extension/build.mjs");
    println!("cargo:rerun-if-changed=../browser-extension/key.json");
    println!("cargo:rerun-if-changed=../package.json");
    let status = std::process::Command::new("node")
        .arg("../browser-extension/build.mjs")
        .status()
        .expect("node is needed to build the web clipper (browser-extension/build.mjs)");
    assert!(status.success(), "browser-extension/build.mjs failed");
    tauri_build::build()
}
