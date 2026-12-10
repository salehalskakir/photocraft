//! SVG import as editable layers.
//!
//! An SVG becomes one layer group. Paths painted with plain colours become **shape layers**
//! (vector, editable, written to PSD as shape layers); everything a shape layer cannot express
//! exactly is rendered with resvg and placed as a **pixel layer** at the same position and stacking
//! order, with a warning naming what was rasterized:
//!
//! | SVG | Result |
//! |---|---|
//! | path with solid fill and/or stroke | shape layer (fill opacity → layer opacity; paint-order and differing fill/stroke opacities split it in two) |
//! | `<g>` with opacity, blend mode, `isolation` or an `id` | layer group (opacity and blend mode kept); an anonymous one around a single layer folds its opacity into that layer |
//! | other `<g>` | flattened into its parent |
//! | gradient / pattern paint, stroke under non-uniform scale or skew | pixel layer |
//! | `<g>` with clip-path, mask or filter | pixel layer (the whole group) |
//! | `<image>` | pixel layer |
//! | `<text>` | not imported (warning): convert text to outlines |
//!
//! Text is left out on purpose: rendering it would depend on the fonts installed on the machine,
//! and logos are delivered with outlined text. Everything else is deterministic.
//!
//! Coordinates: the SVG's user space (after its `viewBox`) is mapped into document pixels by a
//! [`Placement`] (fit into a box, or 1:1 at the origin).

#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::unimplemented, clippy::todo, clippy::unreachable)]

use std::collections::BTreeMap;
use std::fmt;

use photocraft_color::{BlendMode, Color, PixelFormat};
use photocraft_doc::{Fill, FillRule, Knot, Layer, LayerContent, LineCap, LineJoin, Path, PathOp, ShapeLayer, ShapeStroke, StrokeAlign, Subpath};
use photocraft_geom::{Point, Rect};
use photocraft_raster::Surface;
use resvg::tiny_skia;
use resvg::usvg;
use usvg::tiny_skia_path::{PathSegment, Transform};

/// SVG parsing failure.
#[derive(Debug, Clone, PartialEq)]
pub struct SvgError(pub String);

impl fmt::Display for SvgError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "svg: {}", self.0)
    }
}

impl std::error::Error for SvgError {}

/// `true` for an `.svg`/`.svgz` name, or bytes that look like an SVG document.
pub fn is_svg(name: &str, bytes: &[u8]) -> bool {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    if ext == "svg" || ext == "svgz" {
        return true;
    }
    // The root element must be <svg> (after an XML declaration, comments and a doctype).
    let head = &bytes[..bytes.len().min(4096)];
    let text = String::from_utf8_lossy(head);
    let mut t = text.trim_start_matches('\u{feff}').trim_start();
    loop {
        let end = if t.starts_with("<?") {
            t.find("?>").map(|i| i + 2)
        } else if t.starts_with("<!--") {
            t.find("-->").map(|i| i + 3)
        } else if t.starts_with("<!") {
            t.find('>').map(|i| i + 1)
        } else {
            break;
        };
        let Some(end) = end else { return false };
        t = t[end..].trim_start();
    }
    t.starts_with("<svg") && t[4..].starts_with(|c: char| c.is_whitespace() || c == '>' || c == '/')
}

/// How the SVG is fitted into [`Placement::rect`].
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Fit {
    /// Uniform scale so the whole SVG fits inside the box (aligned by [`Placement::align`]).
    #[default]
    Contain,
    /// Uniform scale so the SVG covers the box (may extend past it).
    Cover,
    /// Non-uniform scale to the box exactly.
    Stretch,
    /// No scaling: SVG units are pixels, placed at the box origin (aligned within the box).
    None,
}

impl Fit {
    pub fn parse(s: &str) -> Option<Fit> {
        Some(match s {
            "contain" => Fit::Contain,
            "cover" => Fit::Cover,
            "stretch" | "fill" => Fit::Stretch,
            "none" => Fit::None,
            _ => return None,
        })
    }
}

/// Alignment of the fitted SVG inside its box along one axis.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Align {
    /// Left / top.
    Start,
    #[default]
    Center,
    /// Right / bottom.
    End,
}

impl Align {
    /// `left|top|start`, `center|middle`, `right|bottom|end`.
    pub fn parse(s: &str) -> Option<Align> {
        Some(match s {
            "left" | "top" | "start" => Align::Start,
            "center" | "centre" | "middle" => Align::Center,
            "right" | "bottom" | "end" => Align::End,
            _ => return None,
        })
    }
    fn offset(self, free: f64) -> f64 {
        match self {
            Align::Start => 0.0,
            Align::Center => free / 2.0,
            Align::End => free,
        }
    }
}

/// Where the SVG goes in the document.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Placement {
    /// Target box `[x, y, w, h]` in document pixels; `None` = SVG units 1:1 at `(0, 0)`.
    pub rect: Option<[f64; 4]>,
    pub fit: Fit,
    /// Horizontal and vertical alignment inside `rect`.
    pub align: (Align, Align),
}

/// A parsed SVG.
pub struct Svg {
    tree: usvg::Tree,
    /// The source had `<text>` elements (not imported).
    has_text: bool,
}

/// The result of [`Svg::to_layer`].
#[derive(Clone, Debug)]
pub struct Imported {
    /// A layer group holding the SVG's layers (bottom to top).
    pub layer: Layer,
    /// SVG user units → document pixels: `(sx, sy)` scale and `(tx, ty)` offset.
    pub scale: (f64, f64),
    pub offset: (f64, f64),
    /// Union of the rendered layers' pixel bounds (clipped to the canvas).
    pub bounds: Rect,
    /// Number of vector shape layers.
    pub shapes: usize,
    /// Number of pixel layers (rasterized elements).
    pub pixels: usize,
    /// What was rasterized or left out, and why.
    pub warnings: Vec<String>,
}

impl Svg {
    /// Parses SVG or SVGZ bytes.
    pub fn parse(bytes: &[u8]) -> Result<Svg, SvgError> {
        let opt = usvg::Options::default();
        let tree = usvg::Tree::from_data(bytes, &opt).map_err(|e| SvgError(e.to_string()))?;
        let has_text = contains_text_element(bytes);
        Ok(Svg { tree, has_text })
    }

    /// Intrinsic size in SVG user units (`width`/`height`, else the `viewBox`).
    pub fn size(&self) -> (f64, f64) {
        let s = self.tree.size();
        (f64::from(s.width()), f64::from(s.height()))
    }

    /// The user-space → document transform for `p` as `(sx, sy, tx, ty)`.
    pub fn placement(&self, p: &Placement) -> (f64, f64, f64, f64) {
        let (sw, sh) = self.size();
        let Some([x, y, w, h]) = p.rect else { return (1.0, 1.0, 0.0, 0.0) };
        let (sx, sy) = match p.fit {
            Fit::Contain => {
                let k = (w / sw).min(h / sh);
                (k, k)
            }
            Fit::Cover => {
                let k = (w / sw).max(h / sh);
                (k, k)
            }
            Fit::Stretch => (w / sw, h / sh),
            Fit::None => (1.0, 1.0),
        };
        let tx = x + p.align.0.offset(w - sw * sx);
        let ty = y + p.align.1.offset(h - sh * sy);
        (sx, sy, tx, ty)
    }

    /// Converts the SVG into a layer group named `name`, placed by `placement`, with caches and
    /// pixels in `format` clipped to `canvas`.
    pub fn to_layer(&self, name: &str, placement: &Placement, format: PixelFormat, canvas: Rect) -> Imported {
        let (sx, sy, tx, ty) = self.placement(placement);
        let base = Transform::from_row(sx as f32, 0.0, 0.0, sy as f32, tx as f32, ty as f32);
        let mut cx = Converter { base, format, canvas, reasons: BTreeMap::new(), shapes: 0, pixels: 0, unnamed: BTreeMap::new() };
        let mut children = Vec::new();
        let root = self.tree.root();
        cx.walk(root, &mut children);
        let mut bounds = Rect::EMPTY;
        for l in &children {
            bounds = bounds.union(&layer_bounds(l));
        }
        let mut warnings: Vec<String> = cx.reasons.iter().map(|(why, n)| format!("{n} {why}")).collect();
        if self.has_text {
            warnings.push("<text> elements were not imported: convert text to outlines (paths) in the SVG".to_string());
        }
        if children.is_empty() {
            warnings.push("the SVG has no visible content".to_string());
        }
        Imported { layer: Layer::group(name, children), scale: (sx, sy), offset: (tx, ty), bounds, shapes: cx.shapes, pixels: cx.pixels, warnings }
    }
}

fn contains_text_element(bytes: &[u8]) -> bool {
    // SVGZ is gzip: usvg inflates it, we only sniff plain text here (good enough for a warning).
    bytes.windows(5).any(|w| w == b"<text") || bytes.windows(6).any(|w| w == b":text ")
}

fn layer_bounds(l: &Layer) -> Rect {
    match &l.content {
        LayerContent::Raster(s) => s.content_bounds(),
        LayerContent::Shape(sh) => sh.cache.as_ref().map(Surface::content_bounds).unwrap_or(Rect::EMPTY),
        LayerContent::Group(g) => g.children.iter().fold(Rect::EMPTY, |r, c| r.union(&layer_bounds(c))),
        _ => Rect::EMPTY,
    }
}

struct Converter {
    /// SVG canvas → document pixels.
    base: Transform,
    format: PixelFormat,
    canvas: Rect,
    /// Warning text → count.
    reasons: BTreeMap<&'static str, usize>,
    shapes: usize,
    pixels: usize,
    unnamed: BTreeMap<&'static str, usize>,
}

const WHY_PAINT: &str = "element(s) with gradient or pattern paint were placed as pixels";
const WHY_GROUP: &str = "group(s) with clip-path, mask or filter were placed as pixels";
const WHY_IMAGE: &str = "embedded image(s) were placed as pixels";
const WHY_STROKE: &str = "stroke(s) under non-uniform scale or skew were placed as pixels";
const WHY_OUTSIDE: &str = "rasterized element(s) outside the canvas were left out";

fn blend(b: usvg::BlendMode) -> BlendMode {
    use usvg::BlendMode as U;
    match b {
        U::Normal => BlendMode::Normal,
        U::Multiply => BlendMode::Multiply,
        U::Screen => BlendMode::Screen,
        U::Overlay => BlendMode::Overlay,
        U::Darken => BlendMode::Darken,
        U::Lighten => BlendMode::Lighten,
        U::ColorDodge => BlendMode::ColorDodge,
        U::ColorBurn => BlendMode::ColorBurn,
        U::HardLight => BlendMode::HardLight,
        U::SoftLight => BlendMode::SoftLight,
        U::Difference => BlendMode::Difference,
        U::Exclusion => BlendMode::Exclusion,
        U::Hue => BlendMode::Hue,
        U::Saturation => BlendMode::Saturation,
        U::Color => BlendMode::Color,
        U::Luminosity => BlendMode::Luminosity,
    }
}

fn rgb(c: usvg::Color) -> Color {
    Color::rgb(f32::from(c.red) / 255.0, f32::from(c.green) / 255.0, f32::from(c.blue) / 255.0)
}

/// A solid paint: colour and opacity (`None` for gradients and patterns).
fn solid(p: &usvg::Paint, opacity: f32) -> Option<(Color, f32)> {
    match p {
        usvg::Paint::Color(c) => Some((rgb(*c), opacity)),
        _ => None,
    }
}

impl Converter {
    /// The element's `id`, else `fallback` numbered per kind ("Path 1", "Path 2", "Group 1"…).
    fn name(&mut self, id: &str, fallback: &'static str) -> String {
        if id.is_empty() {
            let n = self.unnamed.entry(fallback).or_default();
            *n += 1;
            format!("{fallback} {n}")
        } else {
            id.to_string()
        }
    }

    /// Children of `g` (paint order = bottom to top) into `out`.
    fn walk(&mut self, g: &usvg::Group, out: &mut Vec<Layer>) {
        let parent = g.abs_transform();
        for node in g.children() {
            match node {
                usvg::Node::Group(cg) => {
                    if cg.clip_path().is_some() || cg.mask().is_some() || !cg.filters().is_empty() {
                        self.raster(node, parent, WHY_GROUP, "Group", out);
                        continue;
                    }
                    let isolated = cg.opacity().get() < 1.0 || cg.blend_mode() != usvg::BlendMode::Normal || cg.isolate();
                    if isolated || !cg.id().is_empty() {
                        let mut kids = Vec::new();
                        self.walk(cg, &mut kids);
                        if kids.is_empty() {
                            continue;
                        }
                        // An anonymous group around one plain layer (SVG `opacity` on a single
                        // element) is that layer with the opacity folded in.
                        if cg.id().is_empty() && cg.blend_mode() == usvg::BlendMode::Normal && kids.len() == 1 && !kids[0].is_group() {
                            if let Some(mut l) = kids.pop() {
                                l.opacity *= cg.opacity().get();
                                out.push(l);
                            }
                            continue;
                        }
                        let name = self.name(cg.id(), "Group");
                        let mut l = Layer::group(name, kids);
                        if isolated {
                            l.blend = blend(cg.blend_mode());
                            l.opacity = cg.opacity().get();
                        }
                        out.push(l);
                    } else {
                        self.walk(cg, out);
                    }
                }
                usvg::Node::Path(p) => {
                    if p.is_visible() {
                        self.path(node, p, parent, out);
                    }
                }
                usvg::Node::Image(i) => {
                    if i.is_visible() {
                        self.raster(node, parent, WHY_IMAGE, "Image", out);
                    }
                }
                // Not produced without usvg's `text` feature; reported from the source instead.
                usvg::Node::Text(_) => {}
            }
        }
    }

    fn path(&mut self, node: &usvg::Node, p: &usvg::Path, parent: Transform, out: &mut Vec<Layer>) {
        let fill = p.fill().map(|f| (solid(f.paint(), f.opacity().get()), f.rule()));
        let stroke = p.stroke().map(|s| (solid(s.paint(), s.opacity().get()), s));
        if fill.as_ref().is_some_and(|(s, _)| s.is_none()) || stroke.as_ref().is_some_and(|(s, _)| s.is_none()) {
            self.raster(node, parent, WHY_PAINT, "Path", out);
            return;
        }
        let m = self.base.pre_concat(p.abs_transform());
        if stroke.is_some() && !uniform(&m) {
            self.raster(node, parent, WHY_STROKE, "Path", out);
            return;
        }
        let rule = match fill.as_ref().map(|(_, r)| *r) {
            Some(usvg::FillRule::EvenOdd) => FillRule::EvenOdd,
            _ => FillRule::NonZero,
        };
        let path = convert_path(p.data(), &m, rule);
        if path.is_empty() {
            return;
        }
        let name = self.name(p.id(), "Path");
        let fill = fill.and_then(|(s, _)| s);
        let stroke = stroke.and_then(|(s, st)| s.map(|(c, o)| (shape_stroke(st, c, &m), o)));
        match (fill, stroke) {
            (Some((fc, fo)), Some((st, so))) if fo == so && p.paint_order() == usvg::PaintOrder::FillAndStroke => {
                out.push(self.shape(name, &path, Some(Fill::Solid(fc)), Some(st), fo));
            }
            (Some((fc, fo)), Some((st, so))) => {
                let f = self.shape(format!("{name} fill"), &path, Some(Fill::Solid(fc)), None, fo);
                let s = self.shape(format!("{name} stroke"), &path, None, Some(st), so);
                if p.paint_order() == usvg::PaintOrder::FillAndStroke {
                    out.extend([f, s]);
                } else {
                    out.extend([s, f]);
                }
            }
            (Some((fc, fo)), None) => out.push(self.shape(name, &path, Some(Fill::Solid(fc)), None, fo)),
            (None, Some((st, so))) => out.push(self.shape(name, &path, None, Some(st), so)),
            (None, None) => {}
        }
    }

    fn shape(&mut self, name: String, path: &Path, fill: Option<Fill>, stroke: Option<ShapeStroke>, opacity: f32) -> Layer {
        let mut sh = ShapeLayer { path: path.clone(), fill, stroke, ..Default::default() };
        sh.cache = Some(photocraft_vector::render_shape(&sh, self.format, self.canvas));
        self.shapes += 1;
        let mut l = Layer::new(name, LayerContent::Shape(sh));
        l.opacity = opacity.clamp(0.0, 1.0);
        l
    }

    /// Renders `node` (with everything it inherits from `parent`, the absolute transform of its
    /// group) into a pixel layer at its document position.
    fn raster(&mut self, node: &usvg::Node, parent: Transform, why: &'static str, fallback: &'static str, out: &mut Vec<Layer>) {
        *self.reasons.entry(why).or_default() += 1;
        let Some(bbox) = node.abs_layer_bounding_box() else { return };
        let Some(db) = bbox.transform(self.base) else { return };
        let r = Rect::new(db.x().floor() as i32 - 1, db.y().floor() as i32 - 1, db.right().ceil() as i32 + 1, db.bottom().ceil() as i32 + 1)
            .intersect(&self.canvas);
        if r.is_empty() {
            *self.reasons.entry(WHY_OUTSIDE).or_default() += 1;
            return;
        }
        let Some(mut pm) = tiny_skia::Pixmap::new(r.width(), r.height()) else { return };
        // resvg::render_node shifts by the node's bounding box; undo that, then map to the
        // document and into the pixmap.
        let ts = Transform::from_translate(-r.x0 as f32, -r.y0 as f32)
            .pre_concat(self.base)
            .pre_concat(parent)
            .pre_concat(Transform::from_translate(bbox.x(), bbox.y()));
        resvg::render_node(node, ts, &mut pm.as_mut());
        let mut bytes = Vec::with_capacity(pm.pixels().len() * 4);
        for px in pm.pixels() {
            let c = px.demultiply();
            bytes.extend_from_slice(&[c.red(), c.green(), c.blue(), c.alpha()]);
        }
        let mut s = Surface::from_interleaved(PixelFormat::RGBA8, r, &bytes);
        if s.format() != self.format {
            s = s.convert(self.format);
        }
        s.prune();
        let name = self.name(node.id(), fallback);
        self.pixels += 1;
        out.push(Layer::new(name, LayerContent::Raster(s)));
    }
}

/// `m` scales both axes alike without skew (within 1 %): a stroke width maps to one width.
fn uniform(m: &Transform) -> bool {
    let sx = f64::from(m.sx).hypot(f64::from(m.ky));
    let sy = f64::from(m.kx).hypot(f64::from(m.sy));
    let dot = f64::from(m.sx) * f64::from(m.kx) + f64::from(m.ky) * f64::from(m.sy);
    let big = sx.max(sy).max(1e-12);
    (sx - sy).abs() <= 0.01 * big && dot.abs() <= 0.01 * sx * sy
}

/// Linear scale of `m` (square root of its area scale).
fn scale_of(m: &Transform) -> f64 {
    (f64::from(m.sx) * f64::from(m.sy) - f64::from(m.kx) * f64::from(m.ky)).abs().sqrt()
}

fn shape_stroke(s: &usvg::Stroke, color: Color, m: &Transform) -> ShapeStroke {
    let w = f64::from(s.width().get());
    let k = scale_of(m);
    ShapeStroke {
        width: (w * k) as f32,
        paint: Fill::Solid(color),
        opacity: 1.0,
        align: StrokeAlign::Center,
        cap: match s.linecap() {
            usvg::LineCap::Butt => LineCap::Butt,
            usvg::LineCap::Round => LineCap::Round,
            usvg::LineCap::Square => LineCap::Square,
        },
        join: match s.linejoin() {
            usvg::LineJoin::Miter | usvg::LineJoin::MiterClip => LineJoin::Miter,
            usvg::LineJoin::Round => LineJoin::Round,
            usvg::LineJoin::Bevel => LineJoin::Bevel,
        },
        miter_limit: s.miterlimit().get(),
        // SVG dashes are in user units; the model stores multiples of the width (scale cancels).
        dashes: s.dasharray().map(|d| d.iter().map(|v| (f64::from(*v) / w) as f32).collect()).unwrap_or_default(),
        dash_offset: (f64::from(s.dashoffset()) / w) as f32,
    }
}

fn map(m: &Transform, p: usvg::tiny_skia_path::Point) -> Point {
    let (x, y) = (f64::from(p.x), f64::from(p.y));
    Point::new(f64::from(m.sx) * x + f64::from(m.kx) * y + f64::from(m.tx), f64::from(m.ky) * x + f64::from(m.sy) * y + f64::from(m.ty))
}

/// Path data → model path in document pixels. Every subpath after the first is a
/// [`PathOp::Join`], so the subpaths are filled together with `rule`, as SVG does.
fn convert_path(data: &usvg::tiny_skia_path::Path, m: &Transform, rule: FillRule) -> Path {
    let mut subs: Vec<Subpath> = Vec::new();
    let mut cur: Option<Subpath> = None;
    let mut start = Point::new(0.0, 0.0);
    let finish = |cur: &mut Option<Subpath>, subs: &mut Vec<Subpath>| {
        if let Some(s) = cur.take()
            && s.knots.len() > 1
        {
            subs.push(s);
        }
    };
    for seg in data.segments() {
        match seg {
            PathSegment::MoveTo(p) => {
                finish(&mut cur, &mut subs);
                start = map(m, p);
                cur = Some(Subpath { closed: false, knots: vec![Knot::corner(start.x, start.y)], op: PathOp::Join });
            }
            PathSegment::LineTo(p) => {
                let q = map(m, p);
                cur.get_or_insert_with(|| Subpath { closed: false, knots: vec![Knot::corner(start.x, start.y)], op: PathOp::Join })
                    .knots
                    .push(Knot::corner(q.x, q.y));
            }
            PathSegment::QuadTo(c, p) => {
                let s = cur.get_or_insert_with(|| Subpath { closed: false, knots: vec![Knot::corner(start.x, start.y)], op: PathOp::Join });
                let (c, p) = (map(m, c), map(m, p));
                if let Some(last) = s.knots.last_mut() {
                    let p0 = last.anchor;
                    // Degree elevation: the cubic with the same curve.
                    last.out_ctrl = Point::new(p0.x + 2.0 / 3.0 * (c.x - p0.x), p0.y + 2.0 / 3.0 * (c.y - p0.y));
                }
                let c2 = Point::new(p.x + 2.0 / 3.0 * (c.x - p.x), p.y + 2.0 / 3.0 * (c.y - p.y));
                s.knots.push(Knot { anchor: p, in_ctrl: c2, out_ctrl: p, smooth: false });
            }
            PathSegment::CubicTo(c1, c2, p) => {
                let s = cur.get_or_insert_with(|| Subpath { closed: false, knots: vec![Knot::corner(start.x, start.y)], op: PathOp::Join });
                let (c1, c2, p) = (map(m, c1), map(m, c2), map(m, p));
                if let Some(last) = s.knots.last_mut() {
                    last.out_ctrl = c1;
                }
                s.knots.push(Knot { anchor: p, in_ctrl: c2, out_ctrl: p, smooth: false });
            }
            PathSegment::Close => {
                if let Some(s) = cur.as_mut() {
                    s.closed = true;
                    // An explicit segment back to the start becomes the closing segment.
                    if s.knots.len() > 2
                        && let (Some(first), Some(last)) = (s.knots.first(), s.knots.last())
                        && (first.anchor.x - last.anchor.x).abs() < 1e-6
                        && (first.anchor.y - last.anchor.y).abs() < 1e-6
                        && let Some(l) = s.knots.pop()
                        && let Some(first) = s.knots.first_mut()
                    {
                        first.in_ctrl = l.in_ctrl;
                    }
                }
                finish(&mut cur, &mut subs);
            }
        }
    }
    finish(&mut cur, &mut subs);
    if let Some(first) = subs.first_mut() {
        first.op = PathOp::Combine;
    }
    Path { subpaths: subs, fill_rule: rule, inverted: false }
}

#[cfg(test)]
mod tests;
