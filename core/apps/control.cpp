// LIBRARIES-----------------------------------------
    #include <iostream>
    #include <string>
    #include <clocale>
    #include <thread>
    #include <chrono>  
    #include <fstream>
    #include <ctime> 
    
    #include "system/shared.hpp"
    #include "system/mission.hpp"
    #include "system/route_optimizer.hpp"
    using namespace std;

json commands;

int lastProcessedCommandID = 0;
/* RESPONSIBILITY
    According to Section 2.4 (Responsibility Allocation) of the Version 1 specification,
    the human operator must be capable of executing all of these tasks if required

    - Defines the search area, objective, launch point, route, altitude, geofence, and safety limits.
    - Approves takeoff and may start, pause, command RTL, or manually control the aircraft.
    - Monitors flight status, map position, and sensor feeds.
    - May cancel any automatic candidate approach or verification sequence.
    - Reviews Mamba-triggered alerts and makes the final Probable rescuee determination.
    - Approves beacon, strobe, smoke, and other consequential guidance actions.
    - Shares confirmed coordinates with rescue teams and handles exceptional emergency decisions.

*/

bool readcommands()
{
    ifstream in("runtime/commands.json");

    if (!in.is_open())
        return false;

    try
    {
        in >> commands;
        in.close();

        return true;
    }
    catch (...)
    {
        in.close();

        return false;
    }
}
void changeComponent(components &comp, string component, bool enabled)
{
    int state = enabled ? 1 : 2;

    if (component == "thermal_camera")
        comp.thermal(state);

    else if (component == "rgb_camera")
        comp.rgb(state);

    else if (component == "infrared_camera")
        comp.infrared(state);

    else if (component == "fmcw_radar")
        comp.fmcw(state);

    else if (component == "speaker")
        comp.speaker(state);

    else if (component == "microphone")
        comp.microphone(state);

    else if (component == "downward_spotlight")
        comp.spotlight(state);

    else if (component == "passive_rf")
        comp.rf(state);

    else if (component == "amber_beacon")
        comp.beacon(state);

    else if (component == "white_strobe")
        comp.strobe(state);

    else if (component == "smoke_marker")
        comp.smoke(state);
    else
    {
        fout << "Unknown component: " << component << endl;
    }
}
void dispatchcommand(mission &mymission, const string &command);

void checkcommands(mission &mymission)
{
    if (!readcommands())
        return;

    if (!commands.contains("id"))
        return;

    if (!commands.contains("command"))
        return;

    if (!commands["id"].is_number_integer())
        return;

    int commandID = commands["id"];


    // Already processed this command.
    if (commandID <= lastProcessedCommandID)
        return;


    string command = commands["command"].is_string() ? commands["command"].get<string>() : "";

    // A missing or wrongly typed argument throws json::exception. Reject the
    // command and keep the control loop alive instead of aborting.
    try
    {
        dispatchcommand(mymission, command);
    }
    catch (const json::exception& e)
    {
        logEvent("CORE", "WARN", "Command " + to_string(commandID) + " (" + command + ") rejected: " + e.what());
        fout << "[" << getTimestamp() << "] COMMAND: " << command << " rejected (" << e.what() << ")" << endl;
    }

    lastProcessedCommandID = commandID;

    runtime["control"]["last_processed_command"] = lastProcessedCommandID;
    saveRuntime();
}
void dispatchcommand(mission &mymission, const string &command)
{
    if (command == "START_MISSION")
    {
        if (!mymission.getsearchplanlocked())
        {
            fout << "[" << getTimestamp() << "] COMMAND: START_MISSION rejected (no search locations configured)" << endl;
            logEvent("MISSION", "WARN", "Mission start rejected | no search locations configured");
        }
        else
        {
            mymission.startmission();
            if (mymission.getmissionstarted())
            {
                fout << "[" << getTimestamp() << "] COMMAND: START_MISSION executed" << endl;
            }
            else
            {
                fout << "[" << getTimestamp() << "] COMMAND: START_MISSION rejected (invalid plan)" << endl;
            }
        }
    }
    else if (command == "RTL")
    {
        mymission.activateRTL();
        fout << "[" << getTimestamp() << "] COMMAND: RTL executed" << endl;
    }
    else if (command == "CHANGE_DEST")
    {
        double lat = commands["arguments"]["latitude"];
        double lon = commands["arguments"]["longitude"];

        mymission.setdestinationhomeOFF();
        mymission.setdestinationconfiguredON();

        mymission.mydrone.mydroneflight.setdestination(lat,lon);

        fout << "[" << getTimestamp()
            << "] COMMAND: CHANGE_DEST executed" << endl;
    }
    else if (command == "SET_SEARCH_LOCATIONS")
    {
        if (mymission.getsearchplanlocked())
        {
            logEvent(
                "MISSION",
                "WARN",
                "Search location update rejected | search plan is locked"
            );
        }
        else if (!commands["arguments"].contains("locations") ||
                 !commands["arguments"]["locations"].is_array() ||
                 commands["arguments"]["locations"].empty())
        {
            logEvent(
                "MISSION",
                "WARN",
                "Search location update rejected | empty location list"
            );
        }
        else
        {
            bool optimize = commands["arguments"].contains("optimize") ? commands["arguments"]["optimize"].get<bool>() : true;

            std::vector<SearchLocation> inputLocations;
            int inputIdCounter = 1;
            for (const auto& loc : commands["arguments"]["locations"])
            {
                SearchLocation sl;
                sl.input_id = inputIdCounter++;
                sl.latitude = loc.at("latitude").get<double>();
                sl.longitude = loc.at("longitude").get<double>();
                inputLocations.push_back(sl);
            }

            SearchLocation start;
            start.latitude = mymission.mydrone.getdronelat();
            start.longitude = mymission.mydrone.getdronelong();

            SearchLocation home;
            home.latitude = mymission.mydrone.myhome.gethomelat();
            home.longitude = mymission.mydrone.myhome.gethomelon();

            double totalDistanceMeters = 0.0;
            std::vector<SearchLocation> finalLocations;

            if (optimize)
            {
                OptimizedRoute route = optimizeRouteGreedy(start, inputLocations, home);
                finalLocations = route.locations;
                totalDistanceMeters = route.totalDistance;
            }
            else
            {
                finalLocations = inputLocations;
                totalDistanceMeters = calculateRouteDistance(start, inputLocations, home);
            }

            json searchPlan = json::object();
            searchPlan["locked"] = true;
            searchPlan["optimization_enabled"] = optimize;
            searchPlan["planning_mode"] = optimize ? "greedy_nearest_neighbor" : "operator_defined";
            searchPlan["total_route_distance_m"] = totalDistanceMeters;
            searchPlan["origin"] = {
                {"latitude", start.latitude},
                {"longitude", start.longitude}
            };
            searchPlan["home"] = {
                {"latitude", home.latitude},
                {"longitude", home.longitude}
            };

            json locArray = json::array();
            int execId = 1;
            for (const auto& loc : finalLocations)
            {
                locArray.push_back({
                    {"id", execId++},
                    {"input_id", loc.input_id},
                    {"latitude", loc.latitude},
                    {"longitude", loc.longitude}
                });
            }
            searchPlan["locations"] = locArray;

            ofstream out("runtime/search_locations.json");
            out << searchPlan.dump(4);
            out.close();

            mymission.setsearchlocations(searchPlan);
            mymission.setsearchplanlockedON();

            runtime["search"]["plan_locked"] = true;
            runtime["search"]["optimization_enabled"] = optimize;
            runtime["search"]["planning_mode"] = optimize ? "greedy_nearest_neighbor" : "operator_defined";
            runtime["search"]["current_location_id"] = 0;
            runtime["search"]["total_locations"] = locArray.size();
            runtime["search"]["destination_searched"] = false;
            runtime["search"]["planned_route_distance_m"] = totalDistanceMeters;
            saveRuntime();

            string modeStr = optimize ? "optimized" : "operator-defined";
            logEvent(
                "MISSION",
                "INFO",
                "Search plan locked (" + modeStr + " | " + to_string(locArray.size()) +
                " locations | total transit: " + to_string((int)totalDistanceMeters) + "m)"
            );

            fout << "[" << getTimestamp()
                 << "] COMMAND: SET_SEARCH_LOCATIONS executed ("
                 << locArray.size() << " locations, " << modeStr << ")" << endl;
        }
    }
    else if (command == "LAUNCH_DRONE")
    {
        mymission.setwaitingforhelpOFF();
        mymission.mydrone.mydroneflight.launch();
        fout << "[" << getTimestamp() << "] COMMAND: LAUNCH_DRONE executed" << endl;
    }
    else if (command == "CHANGE_MODE")
    {
           mymission.mydrone.mydroneflight.setmode(commands["arguments"]["value"]);
           fout << "[" << getTimestamp() << "] COMMAND: CHANGE_MODE executed" << endl;
    }
    else if (command == "CHANGE_ALTITUDE")
    {
        mymission.mydrone.mydroneflight.setaltitude(commands["arguments"]["value"]);
        fout << "[" << getTimestamp() << "] COMMAND: CHANGE_ALTITUDE executed" << endl;
    }
    else if (command == "STOP_FLIGHT")
    {
        mymission.mydrone.stopflight();
        fout << "[" << getTimestamp() << "] COMMAND: STOP_FLIGHT executed" << endl;
    }
    else if (command == "CHANGE_COMPONENT")
    {
        string component = commands["arguments"]["component"];
        bool enabled = commands["arguments"]["enabled"];

        changeComponent(
            mymission.mydrone.comp,
            component,
            enabled
        );

        fout << "[" << getTimestamp()
            << "] COMMAND: CHANGE_COMPONENT executed"
            << endl;
    }
    else if (command == "CHANGE_COMPONENTS")
    {
        bool enabled = commands["arguments"]["enabled"];

        for (const auto& component :
             commands["arguments"]["components"])
        {
            changeComponent(
                mymission.mydrone.comp,
                component.get<string>(),
                enabled
            );
        }

        fout << "[" << getTimestamp()
             << "] COMMAND: CHANGE_COMPONENTS executed"
             << endl;
    }
    else if (command == "RESCUEE_FOUND")
    {
        mymission.configurerescueestate();
        fout << "[" << getTimestamp() << "] COMMAND: RESCUEE_FOUND executed" << endl;
    }
    else if (command == "TRANSMIT_INFO")
    {
        mymission.mydrone.transmitinfo();
        fout << "[" << getTimestamp() << "] COMMAND: TRANSMIT_INFO executed" << endl;
    }
    else if (command == "RESET_MISSION")
    {
        mymission.resetRuntime();
        fout << "[" << getTimestamp() << "] COMMAND: RESET_MISSION executed" << endl;

    }
}
void resetCommands()
{
    commands = json::object();

    ofstream out("runtime/commands.json", ios::trunc);
    out << commands.dump(4);
    out.close();

    lastProcessedCommandID = 0;
}
// MAIN METHOD-------------------------------------
int main()
{
    ifstream activefile("configs/activeconfig.json");

    if (!activefile.is_open())
    {
        cout << "Failed to open activeconfig.json." << endl;
        return 1;
    }

    json active;
    activefile >> active;
    
    int slot = active["slot"];

    if (slot < 1 || slot > 3)
    {
        cout << "Invalid active configuration slot." << endl;
        return 1;
    }

    string slotFolder = "configs/slot" + to_string(slot) + "/";

    string configFile = slotFolder + "config.json";
    string batteryFile = slotFolder + "batterysavemodeconfig.json";
    ifstream configfile(configFile);

    if (!configfile.is_open())
    {
        cout << "Failed to open " << configFile << endl;
        return 1;
    }

    configfile >> config;

    if (config.contains("slot_name") && config["slot_name"].is_string())
    {
        cout << "Loaded Active Slot: " << config["slot_name"].get<string>() << " (Slot " << slot << ")" << endl;
    }


    ifstream batterysavemode(batteryFile);

    if (!batterysavemode.is_open())
    {
        cout << "Failed to open " << batteryFile << endl;
        return 1;
    }

    batterysavemode >> battery;

    resetCommands();

    setlocale(LC_ALL, ".UTF-8");

    mission mymission;

    mymission.resetRuntime();

    fout << "[" << getTimestamp() << "] Control Launched" << endl;
    cout<<"Control launched."<<endl;

    while (true)
    {
        checkcommands(mymission);
        mymission.mydrone.decreasebattery(0.25);
        mymission.batterysystem();
        mymission.mydrone.step(0.5); // 500 ms tick
        mymission.missionstatusupdater();

        this_thread::sleep_for(chrono::milliseconds(500));
    }


    return 0;
}