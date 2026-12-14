//! Behaviour every `PlotterDriver` must exhibit. Run it against a driver backed by its simulator.
//! Uses only the trait, so it applies to any future driver.

use super::PlotterDriver;
use crate::clock::CancelToken;

pub fn run_conformance(make: &dyn Fn() -> Box<dyn PlotterDriver>) {
    identify_is_non_empty(make());
    limits_are_sane(make());
    move_to_reaches_target(make());
    pen_down_is_reported(make());
    job_completes(make());
    cancelled_job_can_be_aborted(make());
    cancel_mid_send_then_abort_recovers(make());
}

const JOB: &[u8] = b"IN;SP1;PU1000,1000;PD3000,1000;PU;SP0;";

fn identify_is_non_empty(mut d: Box<dyn PlotterDriver>) {
    assert!(
        !d.identify().expect("identify").is_empty(),
        "identify must be non-empty"
    );
}

fn limits_are_sane(mut d: Box<dyn PlotterDriver>) {
    let l = d.limits().expect("limits");
    assert!(l.xmin < l.xmax, "xmin < xmax, got {l:?}");
}

fn move_to_reaches_target(mut d: Box<dyn PlotterDriver>) {
    d.move_to(1000, 2000).expect("move_to");
    let p = d.position().expect("position");
    assert_eq!((p.x, p.y), (1000, 2000));
}

fn pen_down_is_reported(mut d: Box<dyn PlotterDriver>) {
    d.pen(true).expect("pen down");
    assert!(d.position().expect("position").pen_down, "pen should be down");
}

fn job_completes(mut d: Box<dyn PlotterDriver>) {
    let cancel = CancelToken::new();
    d.send_job(JOB, &cancel, &mut |_| {}).expect("send_job");
    d.wait_done(&cancel).expect("wait_done");
}

fn cancelled_job_can_be_aborted(mut d: Box<dyn PlotterDriver>) {
    let cancel = CancelToken::new();
    cancel.cancel();
    assert!(
        d.send_job(JOB, &cancel, &mut |_| {}).is_err(),
        "cancelled send must fail"
    );
    d.abort().expect("abort");
}

fn cancel_mid_send_then_abort_recovers(mut d: Box<dyn PlotterDriver>) {
    let identity = d.identify().expect("identify");
    // Large enough that it cannot be sent in one chunk.
    let big = b"PU1000,1000;".repeat(2000);
    let cancel = CancelToken::new();
    let r = d.send_job(&big, &cancel, &mut |_| cancel.cancel());
    assert!(r.is_err(), "send cancelled mid-way must fail");
    d.abort().expect("abort");
    assert_eq!(d.identify().expect("identify after abort"), identity);
    // A cancelled wait for completion leaves an unanswered query behind; abort must clear it as well.
    let cancel = CancelToken::new();
    d.send_job(JOB, &cancel, &mut |_| {}).expect("send_job");
    cancel.cancel();
    assert!(d.wait_done(&cancel).is_err(), "cancelled wait must fail");
    d.abort().expect("abort");
    assert_eq!(d.identify().expect("identify after abort"), identity);
}
