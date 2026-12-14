use plotter_api::*;
use serde_json::json;

#[test]
fn control_request_uses_type_tag() {
    let v = serde_json::to_value(ControlRequest::MoveTo { x: 10, y: -5 }).unwrap();
    assert_eq!(v, json!({"type":"moveTo","x":10,"y":-5}));
}

#[test]
fn connection_uses_kind_tag() {
    let v = serde_json::to_value(Connection::Serial {
        port: "/dev/x".into(),
        baud: None,
    })
    .unwrap();
    assert_eq!(v, json!({"kind":"serial","port":"/dev/x","baud":null}));
}

#[test]
fn limits_source_static_roundtrips() {
    let j = json!({"source":"static","rect":{"xmin":0,"ymin":0,"xmax":100,"ymax":50}});
    let s: LimitsSource = serde_json::from_value(j.clone()).unwrap();
    assert!(matches!(s, LimitsSource::Static { .. }));
    assert_eq!(serde_json::to_value(&s).unwrap(), j);
}

#[test]
fn job_state_lowercase() {
    assert_eq!(serde_json::to_value(JobState::Drawing).unwrap(), json!("drawing"));
}

#[test]
fn tagged_variant_fields_are_camel_case() {
    let v = serde_json::to_value(ControlResponse::Probed {
        identity: "x".into(),
        limits: Limits {
            xmin: 0,
            ymin: 0,
            xmax: 1,
            ymax: 1,
        },
        paper_mode: None,
    })
    .unwrap();
    assert!(v.get("paperMode").is_some());
}
