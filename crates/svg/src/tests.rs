use photocraft_color::{ColorMode, SampleType};
use photocraft_doc::Document;
use photocraft_geom::Size;

use super::*;

const LOGO: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 96" width="240" height="96">
  <path id="mark" d="M48 8 L88 48 L48 88 L8 48 Z" fill="#E8B04B"/>
  <path d="M48 28 L68 48 L48 68 L28 48 Z" fill="#FFFFFF"/>
  <rect x="104" y="22" width="124" height="14" rx="7" fill="#FFFFFF"/>
  <g id="lines" opacity="0.5">
    <rect x="104" y="44" width="96" height="10" rx="5" fill="#FFFFFF"/>
    <rect x="104" y="50" width="112" height="22" rx="5" fill="#E8B04B"/>
  </g>
  <circle cx="200" cy="80" r="10" fill="none" stroke="#0F1B2D" stroke-width="3" stroke-dasharray="4 2"/>
  <path d="M10 90 Q 60 70 110 90" fill="none" stroke="#123456" stroke-width="2" stroke-linecap="round"/>
  <path d="M120 2 h20 v10 h-20 z M124 4 h12 v6 h-12 z" fill="#336699" fill-rule="evenodd"/>
</svg>"##;

fn doc_with(layer: Layer, w: u32, h: u32) -> Document {
    let mut d = Document::new("t", Size::new(w, h), ColorMode::Rgb, SampleType::U8);
    d.layers.push(layer);
    d
}

/// Mean premultiplied difference (0..1) and the share of pixels differing by more than 0.1,
/// between our composite and resvg rendering the same SVG with the same placement.
fn compare(svg: &str, w: u32, h: u32, p: &Placement) -> (f64, f64, Imported) {
    let s = Svg::parse(svg.as_bytes()).unwrap();
    let imp = s.to_layer("logo", p, PixelFormat::RGBA8, Rect::new(0, 0, w as i32, h as i32));
    let doc = doc_with(imp.layer.clone(), w, h);
    let ours = photocraft_compose::flatten(&doc);
    let (sx, sy, tx, ty) = s.placement(p);
    let mut pm = tiny_skia::Pixmap::new(w, h).unwrap();
    resvg::render(&s.tree, Transform::from_row(sx as f32, 0.0, 0.0, sy as f32, tx as f32, ty as f32), &mut pm.as_mut());
    let (mut sum, mut bad) = (0.0, 0usize);
    for (a, b) in ours.px.iter().zip(pm.pixels()) {
        let b = [f64::from(b.red()), f64::from(b.green()), f64::from(b.blue()), f64::from(b.alpha())].map(|v| v / 255.0);
        let aa = f64::from(a[3]);
        let d = (0..3).map(|i| (f64::from(a[i]) * aa - b[i]).abs()).fold((aa - b[3]).abs(), f64::max);
        sum += d;
        if d > 0.1 {
            bad += 1;
        }
    }
    let n = (w * h) as f64;
    (sum / n, bad as f64 / n, imp)
}

#[test]
fn sniffs_svg() {
    assert!(is_svg("logo.SVG", b""));
    assert!(is_svg("x", b"\xef\xbb\xbf  <?xml version=\"1.0\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\"/>"));
    assert!(!is_svg("x.png", b"\x89PNG\r\n"));
    assert!(!is_svg("x", b"<html><body/></html>"));
    assert!(!is_svg("x", b"<html><body><svg/></body></html>"));
    assert!(is_svg("x", b"<!-- logo --><!DOCTYPE svg><svg\n width=\"1\"/>"));
}

#[test]
fn solid_paths_become_shape_layers_matching_resvg() {
    let p = Placement { rect: Some([20.0, 10.0, 480.0, 200.0]), fit: Fit::Contain, align: (Align::Center, Align::Center) };
    let (mean, bad, imp) = compare(LOGO, 520, 220, &p);
    assert_eq!(imp.pixels, 0, "{:?}", imp.warnings);
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    assert_eq!(imp.shapes, 8);
    assert!(mean < 0.004 && bad < 0.004, "mean {mean} bad {bad}");
    // Structure: ids name layers, the opacity group stays a group with its opacity.
    let kids = imp.layer.children().unwrap();
    assert_eq!(kids[0].name, "mark");
    assert!(matches!(kids[0].content, LayerContent::Shape(_)));
    let g = kids.iter().find(|l| l.name == "lines").unwrap();
    assert!((g.opacity - 0.5).abs() < 1e-6 && g.children().unwrap().len() == 2);
    // Contain: 240×96 into 480×200 → ×2, centred vertically (8 px free top and bottom).
    assert_eq!(imp.scale, (2.0, 2.0));
    assert_eq!(imp.offset, (20.0, 14.0));
}

#[test]
fn even_odd_hole_is_kept() {
    let svg =
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><path d="M0 0h40v40H0z M10 10h20v20H10z" fill="#000" fill-rule="evenodd"/></svg>"##;
    let (mean, _, imp) = compare(svg, 40, 40, &Placement::default());
    assert!(mean < 0.002, "{mean}");
    let LayerContent::Shape(sh) = &imp.layer.children().unwrap()[0].content else { panic!() };
    assert_eq!(sh.path.fill_rule, FillRule::EvenOdd);
    assert_eq!(sh.path.subpaths.len(), 2);
    assert!(sh.path.subpaths.iter().all(|s| s.closed));
}

#[test]
fn transforms_and_strokes_scale() {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="100" height="50">
      <g transform="translate(10 5) rotate(15 40 20) scale(1.5)"><rect width="40" height="20" fill="#c00" stroke="#00c" stroke-width="4" stroke-linejoin="round"/></g>
      <ellipse cx="80" cy="30" rx="12" ry="8" fill="#0a0"/>
    </svg>"##;
    let p = Placement { rect: Some([0.0, 0.0, 300.0, 150.0]), ..Default::default() };
    let (mean, bad, imp) = compare(svg, 300, 150, &p);
    assert_eq!(imp.pixels, 0);
    assert!(mean < 0.004 && bad < 0.006, "mean {mean} bad {bad}");
    let LayerContent::Shape(sh) = &imp.layer.children().unwrap()[0].content else { panic!() };
    assert!((sh.stroke.as_ref().unwrap().width - 18.0).abs() < 1e-3); // 4 × 1.5 × 3
}

#[test]
fn unsupported_parts_are_placed_as_pixels_in_order() {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60">
      <defs>
        <linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>
        <clipPath id="c"><circle cx="70" cy="30" r="20"/></clipPath>
        <filter id="b"><feGaussianBlur stdDeviation="2"/></filter>
      </defs>
      <rect width="100" height="60" fill="#eee"/>
      <rect x="5" y="5" width="50" height="20" fill="url(#g)"/>
      <g clip-path="url(#c)"><rect x="40" y="0" width="60" height="60" fill="#080"/></g>
      <g filter="url(#b)"><rect x="10" y="35" width="20" height="15" fill="#008"/></g>
      <rect x="0" y="50" width="20" height="5" fill="#000" transform="scale(2 1)" stroke="#f0f"/>
      <text x="1" y="10">hi</text>
    </svg>"##;
    let (mean, bad, imp) = compare(svg, 100, 60, &Placement::default());
    assert!(mean < 0.004 && bad < 0.01, "mean {mean} bad {bad}");
    assert_eq!((imp.shapes, imp.pixels), (1, 4));
    let kinds: Vec<&str> = imp.layer.children().unwrap().iter().map(|l| l.content.kind_name()).collect();
    assert_eq!(kinds, ["Shape", "Pixel", "Pixel", "Pixel", "Pixel"]);
    let w = imp.warnings.join("\n");
    for needle in ["gradient", "clip-path", "non-uniform", "<text>"] {
        assert!(w.contains(needle), "{needle} missing in {w}");
    }
}

#[test]
fn fit_modes_and_alignment() {
    let s = Svg::parse(br#"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"/>"#).unwrap();
    let at = |fit, align| s.placement(&Placement { rect: Some([10.0, 20.0, 200.0, 200.0]), fit, align });
    assert_eq!(at(Fit::Contain, (Align::End, Align::Start)), (2.0, 2.0, 10.0, 20.0));
    assert_eq!(at(Fit::Contain, (Align::Center, Align::Center)), (2.0, 2.0, 10.0, 70.0));
    assert_eq!(at(Fit::Contain, (Align::Center, Align::End)), (2.0, 2.0, 10.0, 120.0));
    assert_eq!(at(Fit::Cover, (Align::Center, Align::Center)), (4.0, 4.0, -90.0, 20.0));
    assert_eq!(at(Fit::Stretch, (Align::Center, Align::Center)), (2.0, 4.0, 10.0, 20.0));
    assert_eq!(at(Fit::None, (Align::End, Align::Start)), (1.0, 1.0, 110.0, 20.0));
    assert_eq!(s.placement(&Placement::default()), (1.0, 1.0, 0.0, 0.0));
}

#[test]
fn rejects_garbage() {
    assert!(Svg::parse(b"not svg").is_err());
}

#[test]
fn element_opacity_stays_on_the_layer() {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="#000" opacity="0.5"/><rect x="20" width="20" height="20" fill="#f00" fill-opacity="0.25"/></svg>"##;
    let (mean, _, imp) = compare(svg, 40, 20, &Placement::default());
    assert!(mean < 0.003, "{mean}");
    let kids = imp.layer.children().unwrap();
    assert_eq!(kids.iter().map(|l| (l.name.as_str(), l.is_group())).collect::<Vec<_>>(), [("Path 1", false), ("Path 2", false)]);
    assert!((kids[0].opacity - 0.5).abs() < 1e-6 && (kids[1].opacity - 0.25).abs() < 1e-6);
}
