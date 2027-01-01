/* SINGLE SOURCE OF TRUTH for the home nodes, directory, and dedicated pages.
 * id: stable URL slug (lowercase letters, numbers, hyphens). Never rename a published id without redirects.
 * short/name: canvas label and full title; when: role/date; tags: plain-text chips;
 * pts: plain-text overview bullets; link: optional original source/repository URL.
 * demo: optional sensors/timeline/blimp/twin/cooling/arm interactive module.
 * sections: optional [{heading, paragraphs:[], bullets:[], items:[{text, links:[{label, href}]}]}].
 * Add one entry and copy projects/_template/index.html to projects/<id>/index.html.
 * Set data-project in that copied page to the same id. No layout arrays to update.
 * Text is rendered with textContent, not interpreted as HTML. Keep claims factual.
 */
// LANL text paraphrases the owner-provided presentation; client-specific details and assets are omitted.
window.PORTFOLIO_PROJECTS=[
  {
    "id": "mit",
    "demo": "sensors",
    "short": "MIT Auto-ID",
    "name": "MIT Auto-ID Lab",
    "when": "Research Assistant, Jul 2026 - now",
    "tags": [
      "sensors",
      "drones",
      "field research",
      "Isaac Sim",
      "PX4",
      "lidar"
    ],
    "pts": [
      "Design and prototype low-cost, projectile-deployed environmental sensors for temperature, moisture, and canopy microclimate in remote forests.",
      "Own five deliverables for a drone-based forest health monitoring system: deployment platform, low-impact tag attachment mechanism, RF data-retrieval subsystem, deployment-planning software, and projectile-deployed sensors.",
      "Building the deployment-planning software in simulation: a drone maps the forest with lidar, the planner finds canopy gaps a sensor can fall through, and PX4 flies the release mission."
    ],
    "sections": [
      {
        "heading": "Deployment-planning software",
        "paragraphs": [
          "The planner answers one question: where can a drone above the canopy launch a sensor so it reaches the ground without hitting a tree? I am developing it in NVIDIA Isaac Sim with the PX4 autopilot in software-in-the-loop, using the Holybro X500 V2 as the reference airframe. Everything below is simulation; hardware testing has not started."
        ],
        "bullets": [
          "Mapping: the drone flies a lawnmower survey with a simulated Livox Mid-360 lidar over a procedurally generated forest whose tree crowns are partly see-through. The point cloud is georeferenced, split into ground and vegetation, and turned into a terrain model.",
          "Site selection: every candidate point is tested for a clear vertical shaft from above the canopy to the ground. The clear radius each site needs comes from a Monte Carlo drop model with drag, wind gusts, and the drone leaning into the wind.",
          "Mission: the planner picks well-spread sites, orders them into a short route, and writes a QGroundControl mission that PX4 flies.",
          "Onboard wind compensation: a companion computer estimates the wind from the drone's tilt over MAVLink and shifts the hover point by the predicted drift before launching the sensor.",
          "Visual demo: the Isaac Sim window shows planned sites, each launch and the sensor's path, and where every sensor landed, with a camera that follows the drone and the falling sensor."
        ]
      },
      {
        "heading": "Simulation results",
        "paragraphs": [
          "In 5 m/s wind (3 runs x 8 drops), onboard compensation cut the median landing error from 1.16 m to 0.58 m, and all 24 sensors reached the ground cleanly. Without it, one sensor hit a tree.",
          "Across survey settings, the lidar map recovered the ground over the whole plot with about 1.5 cm elevation error. Flying a cross-hatched survey brought the share of unsafe sites the planner marked as safe close to zero when checked against the simulated foliage."
        ]
      }
    ]
  },
  {
    "id": "dynamixel-arm",
    "demo": "arm-twin",
    "short": "Dynamixel Arm",
    "name": "Teleoperated Dynamixel Robot Arm",
    "when": "RAS 455 final project, ASU, Nov - Dec 2026 - in progress",
    "tags": [
      "inverse kinematics",
      "Dynamixel",
      "Python",
      "teleoperation",
      "Isaac Lab",
      "reinforcement learning",
      "three.js"
    ],
    "pts": [
      "Building browser-based control for a robot arm with five joints and a gripper (3 Dynamixel XM430-W350 and 3 XL-320) on a ROBOTIS OpenRB-150: drag the end effector in a 3D view and the arm follows.",
      "Wrote the forward and inverse kinematics, a mixed-servo bus driver, a 50 Hz speed-limited control loop, and a web GUI that also works from a phone on the same WiFi.",
      "Built the robot model from the CAD and used the same model in NVIDIA Isaac Sim, where I trained a reach-and-hold policy with PPO in Isaac Lab and ran it through the robot's own control server."
    ],
    "link": "https://github.com/kaushikgunasekaren/dynamixel-arm-teleop",
    "sections": [
      {
        "heading": "How it works",
        "paragraphs": [
          "A Python server owns the servo bus and runs the kinematics; the browser only sends targets. The OpenRB-150 runs a USB pass-through sketch, so the laptop talks to the servos directly."
        ],
        "bullets": [
          "Teleoperation: a gizmo on the tool tip can be dragged to move or rotate it. Each update runs damped least squares inverse kinematics, seeded from the current target so the arm stays on the same solution branch.",
          "Graceful IK: when the exact pose is out of reach, as it often is for a 5-DOF arm, a soft-orientation solver still puts the tool tip where it was dragged and keeps the orientation as close as it can. The gizmo turns blue in that case and red when the position itself is unreachable.",
          "Safety: an E-STOP that skips the position read and retries, joint limits and server-side speed limits, and a check that refuses to enable torque while any joint is outside its configured limits.",
          "Wireless access: a LAN mode serves the GUI to other devices on the network, protected by a six-digit access code."
        ]
      },
      {
        "heading": "Hardware bring-up",
        "paragraphs": [
          "Several of the servos had been configured by earlier users, so I scanned each one, set IDs 1-6, moved them all to a 1 Mbps bus, and reset a leftover position limit. The XL-320s are rated for 7.4 V while the board passes 12 V to every port, so they take power from a buck converter wired inline after the XM430s."
        ],
        "bullets": [
          "The board would not show up over USB at all until it had 12 V on its power input, and then every command hung. It turned out to be running a leftover test sketch that never read its serial port, so I flashed the ROBOTIS pass-through sketch with arduino-cli.",
          "Torque-off sometimes failed with a read error. The XL-320s were answering goal-position writes that the code didn't wait for, and those stray replies corrupted the next read. Switching to sync writes, which servos never answer, fixed it."
        ]
      },
      {
        "heading": "From CAD to model",
        "paragraphs": [
          "Everything the software knows about the arm's shape comes from the team's Fusion 360 STEP export, so the GUI, the website twin, the simulator and the real robot all share one model."
        ],
        "bullets": [
          "I read the STEP file with OpenCascade: named servo components gave each joint's position, and each servo's output-horn cylinder gave its rotation axis and positive direction. The base yaw servo turned out to be mounted upside down, with its horn bolted to the base (the rebuilt arm fixes it in the base).",
          "Checking which part touches each horn and housing split the assembly into links, which I exported as one mesh per link in that joint's frame. The kinematic zero is the CAD pose, and forward kinematics at zero reproduces every joint position and the fingertip point exactly.",
          "A script turns the same data into a URDF with datasheet torque and speed limits and estimated masses, which Isaac Lab converts into the simulated robot."
        ]
      },
      {
        "heading": "Simulation and learning",
        "paragraphs": [
          "In Isaac Sim the simulated arm tracks joint targets within 0.6° and its tool point matches my kinematics code exactly. Getting there meant fixing settings that silently didn't apply, adding gearbox inertia (armature) so the solver converged, and pinning the base in a way that works when the arm is cloned 1,024 times for training.",
          "The first reach policy reached every target but had learned to touch it and drift away, because the standard task ends the episode on success. Training on full episodes with fine-grained distance rewards fixed that: in about 9 minutes on a laptop GPU, the policy learned to reach and hold, with a mean distance of about 9 mm over whole episodes including each approach."
        ],
        "bullets": [
          "A small bridge rebuilds the exact observation the policy saw in training from the control server's state and sends its joint targets at 30 Hz, so the GUI's joint limits, speed cap and E-STOP still apply.",
          "Run that way against the server's own simulator, whose dynamics differ from Isaac's, the policy held central targets at a median of 4-6 mm."
        ]
      },
      {
        "heading": "Status",
        "paragraphs": [
          "I rebuilt the arm for the demo: the base yaw servo now sits fixed in the base with its horn turning the shoulder, and the XL-320s are daisy-chained after the XM430s with an inline buck converter (11.6 V for the XM430s, 7.2 V for the XL-320s). I re-measured every zero and limit on the rebuilt arm, re-seated the shoulder horn so its encoder rollover sits outside the joint range, and rebuilt the simulated arm to match (it tracks within 0.5°, and the tool point matches my kinematics exactly).",
          "Retrained on the rebuilt arm, the reach policy reaches every target in Isaac with a mean error of about 5 mm. On the real arm it gets within 2-4 mm of each target, then bobs up and down by about 1 cm, holding a median of 10-14 mm (2.6-5.2 mm in simulation). A retrain with randomized joint gains and link masses cut the real arm's error from 10-14 mm to 3.5-9 mm and is now the default. A follow-up trained with action delay and a stillness penalty wobbles as little as 1.6 mm but settles about 20 mm short (a P controller's offset); next is giving the policy integral action. The GUI now has a Policy button: the drag gizmo then moves the policy's target instead of running IK. For real2sim: model the Bluetooth link's ~0.3 s delay, weigh the printed links, and fit each simulated joint's gains and friction to logged step responses.",
          "The demo: Isaac Sim runs on the laptop as a live digital twin of the real arm (on a studio table, with a glowing trail behind the tool tip), the GUI runs on a phone, and the laptop drives the arm over Bluetooth (an ESP32-S3 bridge to the OpenRB, PIN-locked). A Play show button runs a two-minute routine through the normal controller: a wave, picking and placing a 25 mm block, a circle and a figure eight drawn in the air, a rising spiral, a dance with all five joints on offset sine waves, and a bow. The phone view and the Isaac twin follow it live (the twin's block is carried by the gripper), and any GUI command takes over. A Pick & place loop button moves the block between the two pads forever (green to blue, then back), using the show's verified grasp poses; there is no camera, so the server tracks which pad the block is on, and any GUI command stops it (tested in simulation so far). Arm joints move in sync so they start and finish together, except the XL-320s, which jitter when slowed and so always move briskly. The gripper detects a stall on an object and holds instead of tripping the servo's overload shutdown. Over Bluetooth the server never sees the servo's load, so the OpenRB firmware runs that check itself. A setup script installs everything a fresh clone needs. A nine-slide how-it-works presentation is in the repository (docs/presentation). The repository also has an AGENTS.md that gives AI coding assistants the project's architecture, conventions and hardware safety rules."
        ]
      }
    ]
  },
  {
    "id": "isaac-turtlebot",
    "short": "TurtleBot3 ROS 2",
    "name": "ROS 2 Mobile Robot in Isaac Sim",
    "when": "RAS 455 lab, ASU, Oct 2026",
    "tags": [
      "ROS 2",
      "Isaac Sim",
      "lidar",
      "TF",
      "mobile robots"
    ],
    "pts": [
      "Turned a bare TurtleBot3 Burger model in NVIDIA Isaac Sim 6.2 into a ROS 2 robot by building five OmniGraph Action Graphs: simulation clock, /cmd_vel drive, 2D lidar, camera, and odometry/TF.",
      "Validated each layer from an external ROS 2 install before adding the next, then traced a silent lidar dropout to the camera's viewport model and fixed it with both sensors still publishing."
    ],
    "sections": [
      {
        "heading": "What I built",
        "paragraphs": [
          "Each graph owns one interface, so a failure at any stage has only one possible cause. All of it runs in simulation; there is no physical robot."
        ],
        "bullets": [
          "Clock: publishes simulation time on /clock so ROS 2 nodes can run with use_sim_time.",
          "Drive: subscribes to /cmd_vel and feeds a differential controller set to the Burger's 0.16 m wheel separation and 0.025 m wheel radius, which drives the wheel joints.",
          "Lidar: a 2D RTX lidar on the base_scan link publishes 3,600-beam LaserScan messages on /scan.",
          "Camera: a forward camera publishes 640x480 rgb8 images and CameraInfo; the published focal length (549.75 px) matches the 18 mm lens setting.",
          "Odometry and TF: publishes /odom and a single connected tree odom → base_footprint → robot links, with no competing world frame."
        ]
      },
      {
        "heading": "Results",
        "bullets": [
          "A 0.10 m/s forward command moved the robot 0.454 m in a straight line with 3 mm of sideways drift, and a zero command held it still.",
          "A positive yaw-rate command turned it counter-clockwise, confirming the wheel order and sign conventions.",
          "Every topic was checked with ros2 topic, hz, tf2_echo and view_frames, and the lidar scan was viewed in RViz2."
        ]
      },
      {
        "heading": "The bug worth telling",
        "paragraphs": [
          "After the camera was added, /scan still showed a publisher but stopped sending messages. I narrowed it down step by step: the lidar's raw output had zero returns, a lidar outside the robot worked, and removing the camera brought the scan back.",
          "The cause was the roughly 1 m camera model Isaac Sim draws around camera prims. The RTX lidar saw it as real geometry, and every hit fell inside its 1 m minimum range, so all returns were dropped. Hiding the camera's model fixed the lidar while the camera kept rendering. The lesson I kept: re-check every earlier sensor after adding a new one."
        ]
      }
    ]
  },
  {
    "id": "isaac-ur5e",
    "short": "UR5e in Isaac Sim",
    "name": "UR5e Arm Control in Isaac Sim",
    "when": "RAS 455 lab, ASU, Oct 2026",
    "tags": [
      "Isaac Sim",
      "inverse kinematics",
      "Python",
      "manipulators"
    ],
    "pts": [
      "Controlled a simulated 6-DOF Universal Robots UR5e three ways: an OmniGraph joint position controller, GUI inverse kinematics with the Robot Poser, and Python scripts.",
      "Ran joint, Cartesian and rotation moves through a Python IK controller, checking each target's reachability before applying it."
    ],
    "sections": [
      {
        "heading": "Three control paths",
        "bullets": [
          "OmniGraph (joint space): drove all six joints to an absolute radian command that applies every frame while the simulation plays.",
          "Robot Poser (task space): declared the flange as a robot site so the IK solver could use it as the end effector, then saved a named tool pose with a valid solution.",
          "Python: used the course's controller class from the Script Editor for joint moves by list and by joint name, an absolute tool move, a Cartesian offset of (+2, -1, +3) cm, and a tool rotation, each returning a success flag."
        ]
      },
      {
        "heading": "What I took away",
        "paragraphs": [
          "Joint commands always execute but say little about where the tool ends up; tool-pose commands are intuitive but only work when IK finds a solution. Only one controller can own the arm at a time, so the OmniGraph controller and Robot Poser tracking had to be off before scripting.",
          "An IK success flag means the final pose is reachable, not that the path there is collision-free or straight. A status read taken mid-motion showed the flange briefly below the base plane, which is why the next step is motion planning with collision checking."
        ]
      }
    ]
  },
  {
    "id": "lanl",
    "demo": "timeline",
    "short": "LANL Hackathon",
    "name": "LANL x ASU Devils Invent",
    "when": "Programmer & Team Lead | 1st Place, ASU, Mar 2026",
    "tags": [
      "hackathon",
      "prototyping",
      "automation"
    ],
    "pts": [
      "Programmer and Team Lead for Outside The Box, a hackathon prototype addressing an Americium-cleanup challenge from Los Alamos National Laboratory.",
      "Worked with the team on an automated cleanup concept aimed at reducing difficult manual handling and operator exposure.",
      "The team built a working prototype within 48 hours and presented it to LANL judges, earning first place."
    ],
    "sections": [
      {
        "heading": "The challenge",
        "paragraphs": [
          "The project presentation describes a cleanup task that required intensive operator training, awkward working positions, and potential radiation exposure. The team explored automation as a way to reduce direct operator involvement."
        ]
      },
      {
        "heading": "My role",
        "paragraphs": [
          "I served as Programmer and Team Lead. The presentation identifies these roles but does not break down individual code contributions or control-system responsibilities."
        ]
      },
      {
        "heading": "From concept to prototype",
        "paragraphs": [
          "The presentation documents early fixture and end-effector prototypes, exploration of a rotating base, and CAD development. This page summarizes the work at a high level rather than publishing client-specific drawings or operating details."
        ]
      },
      {
        "heading": "Outcome",
        "paragraphs": [
          "As recorded in my resume, the team completed a functional prototype within 48 hours, presented the system to Los Alamos National Laboratory judges, and took first place.",
          "No measured cleanup performance or test results are reported here. The project presentation does not establish validation for use with radioactive material."
        ]
      }
    ],
    "story": [
      {
        "title": "Understand the challenge",
        "body": "The presentation describes awkward manual handling, intensive training needs, and operator exposure. The team explored an automated approach to reduce direct involvement."
      },
      {
        "title": "Explore and prototype",
        "body": "The team developed early fixture and end-effector prototypes and explored a rotating-base concept. These are documented project elements, not assigned hour-by-hour milestones."
      },
      {
        "title": "Develop the design",
        "body": "CAD work supported the prototype concept. Detailed drawings, dimensions, and operating sequences are intentionally not reproduced on this public page."
      },
      {
        "title": "Present the result",
        "body": "The resume records a working prototype built within 48 hours, presentation to LANL judges, and first place. My roles were Programmer and Team Lead."
      }
    ]
  },
  {
    "id": "pu-automations",
    "short": "PU Automations",
    "name": "Devils Invent: PU (Plutonium) Automations",
    "when": "Programmer & Team Lead, ASU, Mar 2025",
    "tags": [
      "hackathon",
      "automation",
      "Dobot"
    ],
    "pts": [
      "Programmer and Team Lead at Devils Invent: PU (Plutonium) Automations, an ASU hackathon with Los Alamos National Laboratory.",
      "Automated glovebox workflow for hazardous material reclamation and disposal: Dobot arm pick-and-place with computer vision and ultrasonic sensing."
    ],
    "link": "https://github.com/kaushikgunasekaren/NexGenRobotics"
  },
  {
    "id": "amass",
    "demo": "blimp",
    "short": "AMASS Blimp",
    "name": "AMASS Lab Blimp",
    "when": "Research Assistant, ASU, 2025",
    "tags": [
      "Raspberry Pi",
      "Python",
      "controls"
    ],
    "pts": [
      "Designed and built an autonomous blimp airframe for the \"Defend the Republic\" national competition.",
      "Programmed a Raspberry Pi in Python for propulsion control."
    ]
  },
  {
    "id": "arms",
    "demo": "twin",
    "name": "ARMS Club",
    "when": "Vice President, Aug 2026 - now",
    "tags": [
      "MuJoCo",
      "Isaac Sim",
      "leadership"
    ],
    "pts": [
      "Help lead a student-run engineering consultancy for corporate clients; contract revenue funds member-led R&D.",
      "Created digital twins of the Unitree Go2 and G1 in MuJoCo and Isaac Sim."
    ]
  },
  {
    "id": "spider",
    "name": "Spider Arm - open-source robotic leg",
    "short": "Spider Arm",
    "when": "Team of four, Sep 2026 - now",
    "tags": [
      "3D printing",
      "embedded",
      "open source"
    ],
    "pts": [
      "Designing, with a team of four, an open-source robotic leg that hobbyists can buy pre-built or customize from open files.",
      "3D-printed structure with metal fasteners; Python over UART/I2C; Bluetooth phone control."
    ]
  },
  {
    "id": "open-source",
    "short": "Open Source",
    "name": "Open Source Contributions",
    "when": "Upstream work in robotics, simulation, and scientific Python",
    "tags": [
      "ROS 2",
      "simulation",
      "kinematics",
      "C++",
      "Python"
    ],
    "pts": [
      "I like fixing the little things that make a robot or simulator behave unexpectedly. I turn those surprises into a reproducible test and a patch when I can.",
      "My upstream work includes a ROS 2 steering-limit fix backported to Jazzy, a Newton soft-body import fix, and numerical fixes in IKPy and SciPy."
    ],
    "sections": [
      {
        "heading": "Merged code changes",
        "items": [
          {
            "text": "Reject inverted position, velocity, and acceleration bounds in the tricycle steering limiter. The project also backported the fix to ROS 2 Jazzy.",
            "links": [
              {
                "label": "ros2_controllers #2812",
                "href": "https://github.com/ros-controls/ros2_controllers/pull/2812"
              },
              {
                "label": "Jazzy backport #2870",
                "href": "https://github.com/ros-controls/ros2_controllers/pull/2870"
              }
            ]
          },
          {
            "text": "Use a physical fallback particle radius when importing USD volume deformables with the stock setting, while preserving non-stock radius overrides.",
            "links": [
              {
                "label": "Newton #4816",
                "href": "https://github.com/newton-physics/newton/pull/4816"
              }
            ]
          },
          {
            "text": "Normalize hinge and slide joint axes imported from MJCF, and reject zero axes.",
            "links": [
              {
                "label": "IKPy #204",
                "href": "https://github.com/Phylliade/ikpy/pull/204"
              }
            ]
          },
          {
            "text": "Forward all arguments in the Gazebo message CLI wrapper, so a flag and its separate value reach the executable together.",
            "links": [
              {
                "label": "gz-msgs #638",
                "href": "https://github.com/gazebosim/gz-msgs/pull/638"
              }
            ]
          },
          {
            "text": "Fix Canberra distance at the signed 64-bit integer limit so the result is nonnegative and independent of argument order.",
            "links": [
              {
                "label": "SciPy #26492",
                "href": "https://github.com/scipy/scipy/pull/26492"
              }
            ]
          },
          {
            "text": "Correct momentum aliases so both spellings resolve to the CODATA 2022 constants.",
            "links": [
              {
                "label": "SciPy #26501",
                "href": "https://github.com/scipy/scipy/pull/26501"
              }
            ]
          },
          {
            "text": "Use the interval bounds in GTSAM's Fourier basis, and fix an out-of-bounds write in its derivative weights for even sizes.",
            "links": [
              {
                "label": "GTSAM #3157",
                "href": "https://github.com/borglab/gtsam/pull/3157"
              }
            ]
          }
        ]
      },
      {
        "heading": "Documentation contributions",
        "items": [
          {
            "text": "Corrected two typos in the Python renderer and MJWarp docs. MuJoCo integrated both edits in a separate upstream commit.",
            "links": [
              {
                "label": "MuJoCo #3707",
                "href": "https://github.com/google-deepmind/mujoco/pull/3707"
              },
              {
                "label": "Upstream commit",
                "href": "https://github.com/google-deepmind/mujoco/commit/c3e3ce47e6ed2519d7200df410644925d7bd279a"
              }
            ]
          },
          {
            "text": "Fixed a comment typo in the ROS 2 Topic Keys tutorial example. No behavior change.",
            "links": [
              {
                "label": "ROS 2 documentation #7314",
                "href": "https://github.com/ros2/ros2_documentation/pull/7314"
              }
            ]
          }
        ]
      },
      {
        "heading": "Open pull requests",
        "items": [
          {
            "text": "In Spatial Math Toolbox for Python, I have open fixes for degenerate rotation axes and for how pose matrices apply a change of frame.",
            "links": [
              {
                "label": "Spatial Math #316",
                "href": "https://github.com/rai-opensource/spatialmath-python/pull/316"
              },
              {
                "label": "Spatial Math #320",
                "href": "https://github.com/rai-opensource/spatialmath-python/pull/320"
              }
            ]
          },
          {
            "text": "In trimesh, I have an open fix for joining vertex colors, which always raised a TypeError.",
            "links": [
              {
                "label": "trimesh #2804",
                "href": "https://github.com/mikedh/trimesh/pull/2804"
              }
            ]
          },
          {
            "text": "In Bullet Physics, I have open fixes for planar joint axes that became NaN when the rotation axis pointed along -X and for createMultiBody ignoring planar joints.",
            "links": [
              {
                "label": "bullet3-legacy #286",
                "href": "https://github.com/bulletphysics/bullet3-legacy/pull/286"
              },
              {
                "label": "bullet3-legacy #287",
                "href": "https://github.com/bulletphysics/bullet3-legacy/pull/287"
              }
            ]
          },
          {
            "text": "In pyntcloud, I have an open fix for random mesh sampling, which bunched points toward one corner of each triangle.",
            "links": [
              {
                "label": "pyntcloud #380",
                "href": "https://github.com/daavoo/pyntcloud/pull/380"
              }
            ]
          },
          {
            "text": "In yourdfpy, I have an open fix for splitting a URDF along joints, which failed when one split joint sat below another.",
            "links": [
              {
                "label": "yourdfpy #81",
                "href": "https://github.com/clemense/yourdfpy/pull/81"
              }
            ]
          },
          {
            "text": "In robosuite, I have an open fix for the arm controller storing its reset goal in the wrong frame, which made the arm drift in mobile base mode.",
            "links": [
              {
                "label": "robosuite #900",
                "href": "https://github.com/ARISE-Initiative/robosuite/pull/900"
              }
            ]
          },
          {
            "text": "In PyPose, I have an open fix for batched matrix-vector products, which could overwrite neighboring memory when writing into an output view.",
            "links": [
              {
                "label": "PyPose #562",
                "href": "https://github.com/pypose/pypose/pull/562"
              }
            ]
          }
        ]
      }
    ]
  },
  {
    "id": "wh",
    "short": "Warehouse Bot",
    "name": "Warehouse Robot Navigation",
    "when": "ASU RAS course project",
    "tags": [
      "Python",
      "Dijkstra",
      "pygame"
    ],
    "pts": [
      "Team project with an interactive warehouse map builder and pathfinder using Dijkstra, written in Python and pygame. The grid above is a nod to it."
    ],
    "link": "https://github.com/kaushikgunasekaren/Autonomous-Warehouse-Robot-Navigation"
  },
  {
    "id": "sdm",
    "demo": "cooling",
    "short": "Motorsports",
    "name": "Sun Devil Motorsports",
    "when": "Team Member, Sep 2024 - now",
    "tags": [
      "Formula SAE",
      "thermal",
      "manufacturing"
    ],
    "pts": [
      "Designed the cooling system for a Formula SAE car and manufactured the body harness with Rapid Harness."
    ]
  },
  {
    "id": "ta",
    "demo": "arm",
    "short": "RAS 101 TA",
    "name": "RAS 101 Learning Assistant",
    "when": "ASU, Aug 2026 - now",
    "tags": [
      "Dobot",
      "teaching"
    ],
    "pts": [
      "Guide students through Dobot programming, manipulation, and intro robotics labs; troubleshoot hardware and software."
    ]
  }
];
