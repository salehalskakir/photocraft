//! SVG import: shape layers that survive PSD and `.pcraft` round trips as shapes.

use photocraft_doc::{Fill, Layer, LayerContent};
use photocraft_io::{ExportOptions, export, import};

const LOGO: &[u8] = br##"<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 48" width="120" height="48">
  <path id="mark" d="M24 4 L44 24 L24 44 L4 24 Z" fill="#E8B04B"/>
  <g id="words" opacity="0.8">
    <rect x="52" y="11" width="62" height="7" rx="3.5" fill="#0F1B2D"/>
    <rect x="52" y="22" width="48" height="5" rx="2.5" fill="#0F1B2D"/>
  </g>
  <circle cx="100" cy="38" r="6" fill="none" stroke="#0F1B2D" stroke-width="2"/>
</svg>"##;

fn shapes(l: &Layer, out: &mut Vec<(String, Option<Fill>, bool)>) {
    match &l.content {
        LayerContent::Shape(sh) => out.push((l.name.clone(), sh.fill.clone(), sh.stroke.is_some())),
        LayerContent::Group(g) => g.children.iter().for_each(|c| shapes(c, out)),
        _ => {}
    }
}

fn all_shapes(layers: &[Layer]) -> Vec<(String, Option<Fill>, bool)> {
    let mut v = Vec::new();
    layers.iter().for_each(|l| shapes(l, &mut v));
    v
}

#[test]
fn svg_opens_as_shape_layers() {
    let r = import("brand/logo.svg", LOGO).unwrap();
    assert!(r.warnings.is_empty(), "{:?}", r.warnings);
    let d = &r.document;
    assert_eq!((d.size.width, d.size.height), (120, 48));
    assert_eq!(d.layers.len(), 1);
    assert_eq!(d.layers[0].name, "logo");
    let s = all_shapes(&d.layers);
    assert_eq!(s.len(), 4);
    assert_eq!(s[0].0, "mark");
    assert!(s[3].2 && s[3].1.is_none(), "circle is stroke-only");
    // Sniffed without an extension too.
    assert_eq!(all_shapes(&import("logo", LOGO).unwrap().document.layers).len(), 4);
}

#[test]
fn svg_shapes_survive_psd_and_pcraft() {
    let doc = import("logo.svg", LOGO).unwrap().document;
    let before = all_shapes(&doc.layers);
    for ext in ["psd", "pcraft"] {
        let bytes = export(&doc, ext, &ExportOptions::default()).unwrap().bytes;
        let back = import(&format!("logo.{ext}"), &bytes).unwrap().document;
        let after = all_shapes(&back.layers);
        assert_eq!(after.len(), before.len(), "{ext}");
        for (a, b) in before.iter().zip(&after) {
            assert_eq!(a.0, b.0, "{ext}");
            assert_eq!(a.2, b.2, "{ext} stroke of {}", a.0);
            match (&a.1, &b.1) {
                (Some(Fill::Solid(x)), Some(Fill::Solid(y))) => {
                    let (x, y) = (x.to_rgb(), y.to_rgb());
                    assert!((0..3).all(|i| (x[i] - y[i]).abs() < 1.0 / 255.0), "{ext} {}: {x:?} vs {y:?}", a.0);
                }
                (None, None) => {}
                other => panic!("{ext} {}: fill changed {other:?}", a.0),
            }
        }
        let words = back.layers[0].children().unwrap().iter().find(|l| l.name == "words").unwrap();
        assert!((words.opacity - 0.8).abs() < 0.01, "{ext} group opacity {}", words.opacity);
    }
}
