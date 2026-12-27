// Free public message services. They only pass the short, encrypted "hello" between the two devices.
// One working address is enough. If they ever stop, put other MQTT-over-wss addresses here.
export const MEETING_POINTS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
export const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];
// Survey button: the address of the form. Leave it empty ('') to hide the button.
export const SURVEY_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScxqLZPO3IMkyMLiB25_YhxC6INiP7V3pZg66XUAGML0PakvA/viewform';
