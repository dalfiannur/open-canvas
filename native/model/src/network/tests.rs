use super::*;

fn blob(vertices: &[[f32; 2]], segments: &[(u32, u32)], regions: &[(u32, &[&[u32]])]) -> Vec<u8> {
    let mut bytes = Vec::new();
    let bytes_of = |count: usize| u32::try_from(count).unwrap().to_le_bytes();
    for count in [vertices.len(), segments.len(), regions.len()] {
        bytes.extend(bytes_of(count));
    }
    for v in vertices {
        bytes.extend(0_u32.to_le_bytes());
        bytes.extend(v[0].to_le_bytes());
        bytes.extend(v[1].to_le_bytes());
    }
    for &(start, end) in segments {
        bytes.extend(0_u32.to_le_bytes());
        bytes.extend(start.to_le_bytes());
        bytes.extend([0.0_f32; 2].map(f32::to_le_bytes).concat());
        bytes.extend(end.to_le_bytes());
        bytes.extend([0.0_f32; 2].map(f32::to_le_bytes).concat());
    }
    for &(word, loops) in regions {
        bytes.extend(word.to_le_bytes());
        bytes.extend(bytes_of(loops.len()));
        for loop_ in loops {
            bytes.extend(bytes_of(loop_.len()));
            for index in *loop_ {
                bytes.extend(index.to_le_bytes());
            }
        }
    }
    bytes
}

const TRIANGLE: [[f32; 2]; 3] = [[0.0, 0.0], [10.0, 0.0], [0.0, 10.0]];

#[test]
fn a_region_is_a_closed_loop_in_its_winding_rule() {
    let bytes = blob(&TRIANGLE, &[(0, 1), (1, 2), (2, 0)], &[(1, &[&[0, 1, 2]])]);
    let network = Network::decode(&bytes, [1.0, 1.0]).unwrap();
    assert_eq!(
        network.outlines(),
        [Outline {
            commands: vec![
                PathCommand::Move([0.0, 0.0]),
                PathCommand::Line([10.0, 0.0]),
                PathCommand::Line([0.0, 10.0]),
                PathCommand::Line([0.0, 0.0]),
                PathCommand::Close,
            ],
            even_odd: false,
        }]
    );
    let even_odd = blob(&TRIANGLE, &[(0, 1), (1, 2), (2, 0)], &[(0, &[&[0, 1, 2]])]);
    assert!(Network::decode(&even_odd, [1.0, 1.0]).unwrap().outlines()[0].even_odd);
}

#[test]
fn segments_no_region_takes_make_an_open_run() {
    // An open run walks from one end, here the first vertex met with a single segment; the
    // segments are stored out of order and one backwards.
    let bytes = blob(&TRIANGLE, &[(2, 1), (0, 1)], &[]);
    let outlines = Network::decode(&bytes, [1.0, 1.0]).unwrap().outlines();
    assert_eq!(outlines.len(), 1);
    assert_eq!(
        outlines[0].commands,
        [
            PathCommand::Move([0.0, 10.0]),
            PathCommand::Line([10.0, 0.0]),
            PathCommand::Line([0.0, 0.0]),
        ]
    );
}

#[test]
fn handles_and_the_drawn_size_scale_with_the_layer() {
    let bytes = blob(&TRIANGLE, &[(0, 1)], &[]);
    let network = Network::decode(&bytes, [2.0, 0.5]).unwrap();
    assert_eq!(
        network.outlines()[0].commands,
        [
            PathCommand::Move([0.0, 0.0]),
            PathCommand::Line([20.0, 0.0])
        ]
    );
}

#[test]
fn a_network_made_of_paths_reads_back_as_it_was() {
    let mut path = BezPath::new();
    path.move_to((0.0, 0.0));
    path.line_to((10.0, 0.0));
    path.curve_to((10.0, 5.0), (5.0, 10.0), (0.0, 10.0));
    path.close_path();
    let mut open = BezPath::new();
    open.move_to((20.0, 0.0));
    open.line_to((30.0, 0.0));
    let mut network = Network::default();
    network.add(&path, Some(true));
    network.add(&open, None);
    let mut moved = Network::default();
    moved.append(&network, Affine::translate((1.0, 2.0)));
    let blob = moved.encode().unwrap();
    let read = Network::decode(&blob, [1.0, 1.0]).unwrap();
    assert_eq!(read, moved);
    assert_eq!(read.filled().len(), 1);
    assert_eq!(
        read.outlines()[0].commands,
        [
            PathCommand::Move([1.0, 2.0]),
            PathCommand::Line([11.0, 2.0]),
            PathCommand::Cubic([11.0, 7.0], [6.0, 12.0], [1.0, 12.0]),
            PathCommand::Line([1.0, 2.0]),
            PathCommand::Close,
        ]
    );
    assert_eq!(
        read.outlines()[1].commands,
        [
            PathCommand::Move([21.0, 2.0]),
            PathCommand::Line([31.0, 2.0])
        ]
    );
}

#[test]
fn a_blob_that_is_cut_short_or_names_a_missing_vertex_is_refused() {
    let bytes = blob(&TRIANGLE, &[(0, 1), (1, 2)], &[(1, &[&[0, 1]])]);
    assert!(Network::decode(&bytes[..bytes.len() - 1], [1.0, 1.0]).is_none());
    assert!(Network::decode(&blob(&TRIANGLE, &[(0, 3)], &[]), [1.0, 1.0]).is_none());
    assert!(Network::decode(&blob(&TRIANGLE, &[(0, 1)], &[(1, &[&[5]])]), [1.0, 1.0]).is_none());
    assert!(Network::decode(&[255; 12], [1.0, 1.0]).is_none());
}
