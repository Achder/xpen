use std::path::Path;

fn main() {
    // `generate_context!` needs `frontendDist` to exist. Seed a placeholder so
    // `cargo clippy/test --workspace` works without a frontend build.
    let dist = Path::new("../dist");
    println!("cargo:rerun-if-changed=../dist");
    if !dist.exists() {
        std::fs::create_dir_all(dist).expect("create ../dist");
        std::fs::write(
            dist.join("index.html"),
            "<!doctype html><title>xpen</title><p>Frontend not built. Run <code>pnpm build</code>.</p>\n",
        )
        .expect("write ../dist/index.html");
    }
    tauri_build::build()
}
