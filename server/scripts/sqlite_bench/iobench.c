// Storage read speed, bypassing the page cache (O_DIRECT): in order in 1 MB reads, and random 4 KB reads.
// Usage: iobench <file of a few GB>
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>
#include <sys/stat.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: %s <file>\n", argv[0]); return 1; }
  int fd = open(argv[1], O_RDONLY | O_DIRECT);
  if (fd < 0) { perror("open O_DIRECT"); return 1; }
  struct stat st; fstat(fd, &st);
  void *buf; posix_memalign(&buf, 4096, 1 << 20);
  double t = now(); long long total = 0; ssize_t r;
  while ((r = pread(fd, buf, 1 << 20, total)) > 0) total += r;
  double s = now() - t;
  printf("sequential_1MB_reads\t%.0f MB\t%.2f s\t%.0f MB/s\n", total / 1048576.0, s, total / 1048576.0 / s);
  long blocks = st.st_size / 4096, n = 20000; srand(1);
  t = now();
  for (long i = 0; i < n; i++) pread(fd, buf, 4096, ((long)rand() * 7919L % blocks) * 4096);
  s = now() - t;
  printf("random_4KB_reads\t%ld reads\t%.2f s\t%.0f reads/s\t%.1f MB/s\n", n, s, n / s, n * 4096 / 1048576.0 / s);
  return 0;
}
