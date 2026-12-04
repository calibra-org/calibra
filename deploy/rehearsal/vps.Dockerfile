# The rehearsal "VPS": a plain Ubuntu 24.04 with systemd and sshd, roughly what a cloud provider
# hands you. Docker is NOT preinstalled — bootstrap.sh installs it, like on the real server. Runs
# privileged with /var/lib/docker and /var/lib/containerd on volumes (overlayfs cannot nest).
FROM ubuntu:24.04

ENV container=docker
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        systemd systemd-sysv dbus openssh-server sudo ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && systemctl enable ssh \
    && systemctl mask systemd-udevd.service systemd-udev-trigger.service getty.target \
        systemd-networkd-wait-online.service \
    && install -d -m 700 /root/.ssh \
    && printf 'PasswordAuthentication no\nPermitRootLogin prohibit-password\n' >/etc/ssh/sshd_config.d/10-rehearsal.conf

STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
